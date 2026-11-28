import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface RecordedTest {
  id: string;            // 'PR-11-004'
  cp: string;            // '11'
  description: string;   // texto entre '· ' y ' ['
  tags: string[];   // ['A3']
  file: string;       // ruta relativa a la raíz, con '/'
  status: 'passed' | 'failed' | 'skipped';   // pending y todo cuentan como skipped
  durationMs: number;
  error: string;         // primer failureMessage o ''
}

export interface WithoutConvention {
  title: string;
  file: string;
  status: string;
}

export interface VitestJsonReport {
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
const REGEX_TITLE = /^(PR-(\d{2,3})-(\d{3})) · (.+?) \[([^\]]+)\]$/;

/** Ejecuta vitest con reporte JSON en `output` (crea la carpeta) sobre los `targets` dados; devuelve el código de salida. */
export function runVitest(targets: string[], output: string, extra: string[] = []): number {
  const outputDir = path.dirname(output);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const vitestBin = path.join('node_modules', 'vitest', 'vitest.mjs');

  const args = [
    vitestBin,
    'run',
    '--reporter=json',
    `--outputFile=${output}`,
    ...extra,
    ...targets,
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
    const errorWithCode = err as { status?: number; code?: number };
    return errorWithCode.status ?? errorWithCode.code ?? 1;
  }
}

/** Lee el reporte; las pruebas cuyo título no sigue la convención van en `sinConvencion`. */
export function readReport(reportPath: string): {
  pruebas: RecordedTest[];
  sinConvencion: WithoutConvention[];
} {
  if (!fs.existsSync(reportPath)) {
    return { pruebas: [], sinConvencion: [] };
  }

  const content = fs.readFileSync(reportPath, 'utf8');
  let data: VitestJsonReport;
  try {
    data = JSON.parse(content) as VitestJsonReport;
  } catch {
    return { pruebas: [], sinConvencion: [] };
  }

  const tests: RecordedTest[] = [];
  const withoutConvention: WithoutConvention[] = [];

  const rootDir = process.cwd();

  if (Array.isArray(data.testResults)) {
    for (const fileResult of data.testResults) {
      let relPath = path.relative(rootDir, fileResult.name).replace(/\\/g, '/');
      if (relPath.startsWith('./')) {
        relPath = relPath.substring(2);
      }

      if (Array.isArray(fileResult.assertionResults)) {
        for (const assertion of fileResult.assertionResults) {
          const match = REGEX_TITLE.exec(assertion.title);
          const rawStatus = assertion.status;
          let status: 'passed' | 'failed' | 'skipped' = 'skipped';
          if (rawStatus === 'passed') {
            status = 'passed';
          } else if (rawStatus === 'failed') {
            status = 'failed';
          }

          if (match) {
            const id = match[1] ?? '';
            const cp = match[2] ?? '';
            const description = match[4] ?? '';
            const tagsStr = match[5] ?? '';
            const tags = tagsStr.split(',').map((e) => e.trim());
            const durationMs = Math.round(assertion.duration ?? 0);
            const error =
              Array.isArray(assertion.failureMessages) && assertion.failureMessages.length > 0
                ? (assertion.failureMessages[0] ?? '')
                : '';

            tests.push({
              id,
              cp,
              description,
              tags,
              file: relPath,
              status,
              durationMs,
              error,
            });
          } else {
            withoutConvention.push({
              title: assertion.title ?? '',
              file: relPath,
              status: rawStatus ?? '',
            });
          }
        }
      }
    }
  }

  return { pruebas: tests, sinConvencion: withoutConvention };
}

