import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface PruebaRegistrada {
  id: string;            // 'PR-11-004'
  cp: string;            // '11'
  descripcion: string;   // texto entre '· ' y ' ['
  etiquetas: string[];   // ['A3']
  archivo: string;       // ruta relativa a la raíz, con '/'
  estado: 'passed' | 'failed' | 'skipped';   // pending y todo cuentan como skipped
  duracionMs: number;
  error: string;         // primer failureMessage o ''
}

export interface SinConvencion {
  titulo: string;
  archivo: string;
  estado: string;
}

export interface ReporteVitestJSON {
  testResults?: Array<{
    name: string;
    assertionResults?: Array<{
      title: string;
      fullName?: string;
      status: 'passed' | 'failed' | 'skipped' | 'pending' | 'todo';
      duration?: number;
      failureMessages?: string[];
    }>;
  }>;
}

/** Expresión del título: ^(PR-(\d{2,3})-(\d{3})) · (.+?) \[([^\]]+)\]$ */
const REGEX_TITULO = /^(PR-(\d{2,3})-(\d{3})) · (.+?) \[([^\]]+)\]$/;

/** Ejecuta vitest con reporte JSON en `salida` (crea la carpeta) sobre los `objetivos` dados; devuelve el código de salida. */
export function correrVitest(objetivos: string[], salida: string, extra: string[] = []): number {
  const dirSalida = path.dirname(salida);
  if (!fs.existsSync(dirSalida)) {
    fs.mkdirSync(dirSalida, { recursive: true });
  }

  const vitestBin = path.join('node_modules', 'vitest', 'vitest.mjs');

  const args = [
    vitestBin,
    'run',
    '--reporter=json',
    `--outputFile=${salida}`,
    ...extra,
    ...objetivos,
  ];

  try {
    // La salida de vitest se descarta: el resultado se lee del reporte JSON y el script imprime solo su resumen.
    execFileSync(process.execPath, args, {
      stdio: 'pipe',
      cwd: process.cwd(),
      maxBuffer: 256 * 1024 * 1024,
    });
    return 0;
  } catch (err: unknown) {
    const errorConCode = err as { status?: number; code?: number };
    return errorConCode.status ?? errorConCode.code ?? 1;
  }
}

/** Lee el reporte; las pruebas cuyo título no sigue la convención van en `sinConvencion`. */
export function leerReporte(ruta: string): {
  pruebas: PruebaRegistrada[];
  sinConvencion: SinConvencion[];
} {
  if (!fs.existsSync(ruta)) {
    return { pruebas: [], sinConvencion: [] };
  }

  const contenido = fs.readFileSync(ruta, 'utf8');
  let data: ReporteVitestJSON;
  try {
    data = JSON.parse(contenido) as ReporteVitestJSON;
  } catch {
    return { pruebas: [], sinConvencion: [] };
  }

  const pruebas: PruebaRegistrada[] = [];
  const sinConvencion: SinConvencion[] = [];

  const rootDir = process.cwd();

  if (Array.isArray(data.testResults)) {
    for (const fileResult of data.testResults) {
      let relPath = path.relative(rootDir, fileResult.name).replace(/\\/g, '/');
      if (relPath.startsWith('./')) {
        relPath = relPath.substring(2);
      }

      if (Array.isArray(fileResult.assertionResults)) {
        for (const assertion of fileResult.assertionResults) {
          const match = REGEX_TITULO.exec(assertion.title);
          const rawStatus = assertion.status;
          let estado: 'passed' | 'failed' | 'skipped' = 'skipped';
          if (rawStatus === 'passed') {
            estado = 'passed';
          } else if (rawStatus === 'failed') {
            estado = 'failed';
          }

          if (match) {
            const id = match[1] ?? '';
            const cp = match[2] ?? '';
            const descripcion = match[4] ?? '';
            const etiquetasStr = match[5] ?? '';
            const etiquetas = etiquetasStr.split(',').map((e) => e.trim());
            const duracionMs = Math.round(assertion.duration ?? 0);
            const error =
              Array.isArray(assertion.failureMessages) && assertion.failureMessages.length > 0
                ? (assertion.failureMessages[0] ?? '')
                : '';

            pruebas.push({
              id,
              cp,
              descripcion,
              etiquetas,
              archivo: relPath,
              estado,
              duracionMs,
              error,
            });
          } else {
            sinConvencion.push({
              titulo: assertion.title ?? '',
              archivo: relPath,
              estado: rawStatus ?? '',
            });
          }
        }
      }
    }
  }

  return { pruebas, sinConvencion };
}

