import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { correrVitest, leerReporte } from './apoyo/vitest-json.js';

interface OpcionesArgs {
  modo: 'rapido' | 'completo';
  carga: boolean;
  cp?: string;
}

function parsearArgs(): OpcionesArgs {
  const args = process.argv.slice(2);
  let modo: 'rapido' | 'completo' = 'rapido';
  let carga = false;
  let cp: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--completo') {
      modo = 'completo';
    } else if (arg === '--rapido') {
      modo = 'rapido';
    } else if (arg === '--carga') {
      carga = true;
    } else if (arg === '--cp') {
      cp = args[i + 1] ?? undefined;
      i++;
    }
  }

  return { modo, carga, cp };
}

const METRICAS_TEXTO: Record<string, string> = {
  Q1: '100 % pasando, 0 omitidas',
  Q2: '≥80 % total; ≥90 % dominio, aplicacion, auth',
  'Q3-tsc': '0 errores de tsc',
  'Q3-eslint': '0 errores de ESLint',
  Q4: 'rutas = OpenAPI',
  Q5: 'RF-01…13 y RS Must con prueba',
  Q6: 'errores uniformes',
  A1: '0 violaciones de capas',
  A2: 'pg/@supabase solo en infraestructura',
  A3: 'un dueño por tabla',
  A4: 'mandato I/L respetado',
  A5: '0 SQL fuera de repositorios',
  A6: '0 repositorios ajenos',
  S1: 'sin token válido → 401',
  S2: 'rol/nivel no declarado → 403',
  S3: 'id ajeno → 404',
  S4: 'admin aal1 → 403',
  S5: 'entradas inválidas → 400',
  S6: 'sin inyección SQL',
  S7: 'cabeceras, CORS, 413',
  S8: 'límites → 429',
  S9: 'integridad → 409',
  S10: 'cifrado en reposo',
  S11: 'archivos seguros',
  S12: 'consentimiento',
  S13: 'dirección protegida',
  S14: 'pagos íntegros',
  S15: 'bitácora',
  S16: 'errores y logs sin secretos',
  S17: 'sin secretos en el repo',
  S18: 'suspensión revoca',
  S19: 'Realtime restringido',
  S20: 'audit: 0 críticas/altas',
  S21: 'aislamiento de pruebas',
  P1: 'p95 ≤ 800 ms con 40 VU',
  P2: 'p95 pantallas ≤ 3 s',
  P3: 'arranque ≤ 5 s',
  P4: 'outbox ≤ 5 s',
  P5: 'expiración ≤ 2 min',
  P6: 'listados ≤ 50',
  P7: 'batería ≤ 15 min',
};

interface FilaTabla {
  id: string;
  meta: string;
  valor: string;
  resultado: 'OK' | 'FALLA' | 'PENDIENTE';
  errorDetalle?: string;
}

function verificarQ3Tsc(): FilaTabla {
  const meta = METRICAS_TEXTO['Q3-tsc'] ?? '';
  const tscBin = path.join('node_modules', 'typescript', 'bin', 'tsc');
  try {
    execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.json'], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });
    return { id: 'Q3-tsc', meta, valor: '0', resultado: 'OK' };
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string };
    const salida = (err.stdout ?? '') + (err.stderr ?? '');
    const lineasError = salida.split('\n').filter((l) => l.includes('error TS'));
    const cant = lineasError.length;
    return {
      id: 'Q3-tsc',
      meta,
      valor: `${cant}`,
      resultado: 'FALLA',
      errorDetalle: salida,
    };
  }
}

function verificarQ3Eslint(): FilaTabla {
  const meta = METRICAS_TEXTO['Q3-eslint'] ?? '';
  const eslintBin = path.join('node_modules', 'eslint', 'bin', 'eslint.js');
  try {
    execFileSync(process.execPath, [eslintBin, '.'], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });
    return { id: 'Q3-eslint', meta, valor: '0', resultado: 'OK' };
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string };
    const salida = (err.stdout ?? '') + (err.stderr ?? '');
    return {
      id: 'Q3-eslint',
      meta,
      valor: 'errores de lint',
      resultado: 'FALLA',
      errorDetalle: salida,
    };
  }
}

function verificarS17(): FilaTabla {
  const meta = METRICAS_TEXTO['S17'] ?? '';
  try {
    execFileSync('git', ['check-ignore', '-q', '.env'], { cwd: process.cwd() });
  } catch {
    return {
      id: 'S17',
      meta,
      valor: '.env no ignorado',
      resultado: 'FALLA',
      errorDetalle: '.env no está en .gitignore o git check-ignore falló',
    };
  }

  // La llave service_role solo puede aparecer donde se lee (configuracion), se entrega (composicion) y se usa (infraestructura).
  const permitidas = ['src/infraestructura/', 'src/configuracion/', 'src/composicion/'];
  let hallazgoRole = false;
  let archivoRole = '';

  function buscarRoleEnDir(dir: string) {
    if (!fs.existsSync(dir) || hallazgoRole) return;
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      const relativa = path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
      if (item.isDirectory()) {
        if (!permitidas.some((p) => `${relativa}/`.startsWith(p))) buscarRoleEnDir(fullPath);
      } else if (item.isFile() && /\.(ts|js|mjs|cjs)$/.test(item.name)) {
        const contenido = fs.readFileSync(fullPath, 'utf8');
        if (/service_?role/i.test(contenido)) {
          hallazgoRole = true;
          archivoRole = relativa;
          return;
        }
      }
    }
  }

  buscarRoleEnDir(path.join(process.cwd(), 'src'));

  if (hallazgoRole) {
    return {
      id: 'S17',
      meta,
      valor: 'service_role hallado',
      resultado: 'FALLA',
      errorDetalle: `Uso no autorizado de service_role en ${archivoRole}`,
    };
  }

  let gitleaksSalida = '';
  let gitleaksOk = false;
  let gitleaksDisponible = false;

  try {
    gitleaksSalida = execFileSync('gitleaks', ['git', '.', '--no-banner', '--redact'], {
      encoding: 'utf8',
      cwd: process.cwd(),
      stdio: 'pipe',
    });
    gitleaksOk = true;
    gitleaksDisponible = true;
  } catch (e: unknown) {
    const err = e as { code?: string; status?: number; stdout?: string; stderr?: string };
    if (err.code !== 'ENOENT') {
      gitleaksDisponible = true;
      if (err.status === 0) gitleaksOk = true;
      else gitleaksSalida = (err.stdout ?? '') + (err.stderr ?? '');
    }
  }

  let dockerActivo = false;
  if (!gitleaksDisponible) {
    try {
      execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', stdio: 'pipe', timeout: 20_000 });
      dockerActivo = true;
    } catch (e: unknown) {
      // El cliente docker sale con 1 también cuando el daemon no responde: eso es "no disponible", no una fuga.
      gitleaksSalida = (e as { stderr?: string }).stderr ?? String(e);
    }
  }

  if (!gitleaksDisponible && dockerActivo) {
    try {
      const rootAbs = process.cwd();
      gitleaksSalida = execFileSync(
        'docker',
        ['run', '--rm', '-v', `${rootAbs}:/repo`, 'ghcr.io/gitleaks/gitleaks:v8.21.2', 'git', '/repo', '--no-banner', '--redact'],
        { encoding: 'utf8', cwd: process.cwd(), stdio: 'pipe' }
      );
      gitleaksOk = true;
      gitleaksDisponible = true;
    } catch (e: unknown) {
      const err = e as { status?: number; stdout?: string; stderr?: string };
      const salida = (err.stdout ?? '') + (err.stderr ?? '');
      // gitleaks informa "leaks found: N" y sale con 1. Cualquier otra falla es de Docker o de la imagen.
      if (err.status === 1 && /leaks found/i.test(salida)) {
        gitleaksDisponible = true;
      }
      gitleaksSalida = salida || String(e);
    }
  }

  if (!gitleaksDisponible) {
    return {
      id: 'S17',
      meta,
      valor: 'gitleaks no disponible',
      resultado: 'FALLA',
      errorDetalle: 'gitleaks no disponible: instale gitleaks o inicie Docker.\n' + gitleaksSalida,
    };
  }

  if (!gitleaksOk) {
    return {
      id: 'S17',
      meta,
      valor: 'hallazgos: secretos detectados',
      resultado: 'FALLA',
      errorDetalle: gitleaksSalida || 'gitleaks encontró posibles secretos',
    };
  }

  return { id: 'S17', meta, valor: 'hallazgos: 0', resultado: 'OK' };
}

function verificarS20(): FilaTabla {
  const meta = METRICAS_TEXTO['S20'] ?? '';
  const npmCliPath = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  let salida = '';
  try {
    salida = execFileSync(process.execPath, [npmCliPath, 'audit', '--json'], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string };
    salida = (err.stdout ?? '') + (err.stderr ?? '');
  }

  try {
    const json = JSON.parse(salida);
    const vulns = json?.metadata?.vulnerabilities || {};
    const critical = vulns.critical ?? 0;
    const high = vulns.high ?? 0;
    const valorStr = `crit ${critical} · alta ${high}`;
    if (critical + high === 0) {
      return { id: 'S20', meta, valor: valorStr, resultado: 'OK' };
    } else {
      return { id: 'S20', meta, valor: valorStr, resultado: 'FALLA', errorDetalle: salida };
    }
  } catch {
    return { id: 'S20', meta, valor: 'error parseando audit', resultado: 'FALLA', errorDetalle: salida };
  }
}

function verificarQ2(): FilaTabla {
  const meta = METRICAS_TEXTO['Q2'] ?? '';
  const rutaSummary = path.join(process.cwd(), 'coverage', 'coverage-summary.json');
  if (!fs.existsSync(rutaSummary)) {
    return { id: 'Q2', meta, valor: 'sin coverage', resultado: 'FALLA', errorDetalle: 'No coverage-summary.json' };
  }

  try {
    const summary = JSON.parse(fs.readFileSync(rutaSummary, 'utf8'));
    const totalPct = summary?.total?.lines?.pct ?? 0;
    let domCovered = 0, domTotal = 0, appCovered = 0, appTotal = 0, authCovered = 0, authTotal = 0;
    for (const key of Object.keys(summary)) {
      if (key === 'total') continue;
      const relKey = path.relative(process.cwd(), key).replace(/\\/g, '/');
      const item = summary[key]?.lines;
      if (!item) continue;
      if (relKey.startsWith('src/dominio/')) { domCovered += item.covered; domTotal += item.total; }
      else if (relKey.startsWith('src/aplicacion/')) { appCovered += item.covered; appTotal += item.total; }
      else if (relKey.startsWith('src/interfaces/http/middlewares/') && (relKey.includes('autentic') || relKey.includes('autoriz'))) {
        authCovered += item.covered; authTotal += item.total;
      }
    }
    const domPct = domTotal > 0 ? (domCovered / domTotal) * 100 : 100;
    const appPct = appTotal > 0 ? (appCovered / appTotal) * 100 : 100;
    const authPct = authTotal > 0 ? (authCovered / authTotal) * 100 : 100;
    const valorStr = `total ${totalPct.toFixed(1)} % · dom ${domPct.toFixed(1)} % · app ${appPct.toFixed(1)} % · auth ${authPct.toFixed(1)} %`;
    let ok = totalPct >= 80;
    if (domTotal > 0 && domPct < 90) ok = false;
    if (appTotal > 0 && appPct < 90) ok = false;
    if (authTotal > 0 && authPct < 90) ok = false;
    return { id: 'Q2', meta, valor: valorStr, resultado: ok ? 'OK' : 'FALLA' };
  } catch (e: unknown) {
    return { id: 'Q2', meta, valor: 'error', resultado: 'FALLA', errorDetalle: String(e) };
  }
}

async function main() {
  const opts = parsearArgs();
  const objetivos: string[] = [];
  const extraVitest: string[] = [];
  const archivoSalida = `tmp/verificar-${Date.now()}.json`;

  if (opts.modo === 'rapido') {
    const candidatas = ['tests/unitarias', 'tests/arquitectura', 'tests/api', 'tests/seguridad'];
    for (const c of candidatas) {
      if (fs.existsSync(path.join(process.cwd(), c))) objetivos.push(c);
    }
    if (opts.cp && fs.existsSync(path.join(process.cwd(), 'tests/integracion'))) {
      objetivos.push('tests/integracion');
      extraVitest.push('-t', `PR-${opts.cp}-`);
    }
  } else {
    objetivos.push('tests');
    extraVitest.push('--coverage', '--exclude', 'tests/carga/**');
    if (opts.carga && fs.existsSync(path.join(process.cwd(), 'tests/carga'))) objetivos.push('tests/carga');
  }

  correrVitest(objetivos, archivoSalida, extraVitest);
  const { pruebas, sinConvencion } = leerReporte(archivoSalida);
  const tablaFilas: FilaTabla[] = [];

  const totalPruebas = pruebas.length;
  const pasanPruebas = pruebas.filter((p) => p.estado === 'passed').length;
  const fallanPruebas = pruebas.filter((p) => p.estado === 'failed').length;
  const omitidasPruebas = pruebas.filter((p) => p.estado === 'skipped').length;
  tablaFilas.push({
    id: 'Q1',
    meta: METRICAS_TEXTO['Q1'] ?? '',
    valor: `${pasanPruebas}/${totalPruebas}`,
    resultado: (fallanPruebas > 0 || omitidasPruebas > 0 || totalPruebas === 0 || sinConvencion.length > 0) ? 'FALLA' : 'OK',
  });

  tablaFilas.push(verificarQ3Tsc());
  tablaFilas.push(verificarQ3Eslint());
  if (opts.modo === 'completo') tablaFilas.push(verificarQ2());
  tablaFilas.push(verificarS17());
  if (opts.modo === 'completo') tablaFilas.push(verificarS20());

  const listaRapido = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'S1', 'S2', 'S3', 'S5', 'S6', 'S7'];
  const listaCompleto = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'Q4', 'Q5', 'Q6', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S18', 'S19', 'S21', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
  if (opts.carga) listaCompleto.push('P1');
  const listaEtiquetas = opts.modo === 'rapido' ? listaRapido : listaCompleto;

  for (const et of listaEtiquetas) {
    const meta = METRICAS_TEXTO[et] ?? 'Métrica';
    const pruebasEt = pruebas.filter((p) => p.etiquetas.includes(et));
    if (pruebasEt.length === 0) tablaFilas.push({ id: et, meta, valor: '0/0', resultado: 'PENDIENTE' });
    else {
      const pasan = pruebasEt.filter((p) => p.estado === 'passed').length;
      tablaFilas.push({ id: et, meta, valor: `${pasan}/${pruebasEt.length}`, resultado: pasan === pruebasEt.length ? 'OK' : 'FALLA' });
    }
  }

  // Detalle de Q1: qué pruebas fallaron, se omitieron o no siguen la convención de nombre.
  const filaQ1 = tablaFilas.find((f) => f.id === 'Q1');
  if (filaQ1 && filaQ1.resultado === 'FALLA') {
    const lineas = [
      ...pruebas.filter((p) => p.estado !== 'passed').map((p) => `${p.estado}: ${p.id} (${p.archivo}) ${p.error.split('\n')[0] ?? ''}`),
      ...sinConvencion.map((s) => `sin convención: "${s.titulo}" (${s.archivo})`),
    ];
    if (totalPruebas === 0) lineas.push('vitest no produjo resultados (revisa tmp/ y que existan pruebas)');
    filaQ1.errorDetalle = lineas.join('\n');
  }
  for (const fila of tablaFilas) {
    if (fila.resultado === 'FALLA' && !fila.errorDetalle) {
      const pruebasEt = pruebas.filter((p) => p.etiquetas.includes(fila.id) && p.estado !== 'passed');
      if (pruebasEt.length > 0) fila.errorDetalle = pruebasEt.map((p) => `${p.estado}: ${p.id} ${p.error.split('\n')[0] ?? ''}`).join('\n');
    }
  }

  console.log(`${'ID'.padEnd(11)}| ${'Meta'.padEnd(46)}| ${'Valor'.padEnd(48)}| Resultado`);
  for (const fila of tablaFilas) console.log(`${fila.id.padEnd(11)}| ${fila.meta.padEnd(46)}| ${fila.valor.padEnd(48)}| ${fila.resultado}`);

  for (const fila of tablaFilas.filter((f) => f.resultado === 'FALLA' && f.errorDetalle)) {
    console.log(`\n--- ${fila.id} ---`);
    console.log((fila.errorDetalle ?? '').split('\n').slice(0, 15).join('\n'));
  }

  try {
    if (fs.existsSync(archivoSalida)) fs.unlinkSync(archivoSalida);
  } catch {
    // Si no se puede borrar el reporte temporal no afecta al resultado; queda en tmp/, que está ignorada.
  }
  process.exit(tablaFilas.some((f) => f.resultado === 'FALLA') ? 1 : 0);
}

main().catch((e: unknown) => {
  console.error('verificar: error inesperado:', e);
  process.exit(1);
});
