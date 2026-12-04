import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { traceability } from './support/requirements.js';
import { runVitest, readReport } from './support/vitest-json.js';

interface ArgOptions {
  mode: 'quick' | 'full';
  load: boolean;
  cp?: string;
}

function parseArgs(): ArgOptions {
  const args = process.argv.slice(2);
  let mode: 'quick' | 'full' = 'quick';
  let load = false;
  let cp: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--full') {
      mode = 'full';
    } else if (arg === '--quick') {
      mode = 'quick';
    } else if (arg === '--load') {
      load = true;
    } else if (arg === '--cp') {
      cp = args[i + 1] ?? undefined;
      i++;
    }
  }

  return { mode, load, cp };
}

const METRIC_TEXT: Record<string, string> = {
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
  // Ajustado una vez en CP8.2 (red hasta ca-central-1): ver tests/load/load.test.ts.
  P1: 'p95 ≤ 2 s con 40 usuarios (ajustado)',
  P2: 'p95 pantallas ≤ 3 s',
  P3: 'arranque ≤ 5 s',
  P4: 'outbox ≤ 5 s',
  P5: 'expiración ≤ 2 min',
  P6: 'listados ≤ 50',
  P7: 'batería ≤ 15 min',
};

interface TableRow {
  id: string;
  meta: string;
  value: string;
  result: 'OK' | 'FALLA' | 'PENDIENTE';
  detailError?: string;
}

function verifyQ3Tsc(): TableRow {
  const meta = METRIC_TEXT['Q3-tsc'] ?? '';
  const tscBin = path.join('node_modules', 'typescript', 'bin', 'tsc');
  try {
    execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.json'], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });
    return { id: 'Q3-tsc', meta, value: '0', result: 'OK' };
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string };
    const output = (err.stdout ?? '') + (err.stderr ?? '');
    const errorLines = output.split('\n').filter((l) => l.includes('error TS'));
    const count = errorLines.length;
    return {
      id: 'Q3-tsc',
      meta,
      value: `${count}`,
      result: 'FALLA',
      detailError: output,
    };
  }
}

function verifyQ3Eslint(): TableRow {
  const meta = METRIC_TEXT['Q3-eslint'] ?? '';
  const eslintBin = path.join('node_modules', 'eslint', 'bin', 'eslint.js');
  try {
    execFileSync(process.execPath, [eslintBin, '.'], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });
    return { id: 'Q3-eslint', meta, value: '0', result: 'OK' };
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string };
    const output = (err.stdout ?? '') + (err.stderr ?? '');
    return {
      id: 'Q3-eslint',
      meta,
      value: 'errores de lint',
      result: 'FALLA',
      detailError: output,
    };
  }
}

function verifyS17(): TableRow {
  const meta = METRIC_TEXT['S17'] ?? '';
  try {
    execFileSync('git', ['check-ignore', '-q', '.env'], { cwd: process.cwd() });
  } catch {
    return {
      id: 'S17',
      meta,
      value: '.env no ignorado',
      result: 'FALLA',
      detailError: '.env no está en .gitignore o git check-ignore falló',
    };
  }

  // La llave service_role solo puede aparecer donde se lee (config/), se entrega (composition/) y se usa (infrastructure/).
  const allowed = ['src/infrastructure/', 'src/config/', 'src/composition/'];
  let roleFound = false;
  let roleFile = '';

  function findRoleInDir(dir: string) {
    if (!fs.existsSync(dir) || roleFound) return;
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      const relative = path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
      if (item.isDirectory()) {
        if (!allowed.some((p) => `${relative}/`.startsWith(p))) findRoleInDir(fullPath);
      } else if (item.isFile() && /\.(ts|js|mjs|cjs)$/.test(item.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (/service_?role/i.test(content)) {
          roleFound = true;
          roleFile = relative;
          return;
        }
      }
    }
  }

  findRoleInDir(path.join(process.cwd(), 'src'));

  if (roleFound) {
    return {
      id: 'S17',
      meta,
      value: 'service_role hallado',
      result: 'FALLA',
      detailError: `Uso no autorizado de service_role en ${roleFile}`,
    };
  }

  // Local only: no Docker (Randy, 2026-11-21). Uses the gitleaks binary from PATH or from the ignored
  // `.tools/` folder.
  const localBinary = path.join(process.cwd(), '.tools', process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks');
  const candidates = ['gitleaks', ...(fs.existsSync(localBinary) ? [localBinary] : [])];
  let outputGitleaks = '';
  let gitleaksOk = false;
  let availableGitleaks = false;

  for (const binary of candidates) {
    try {
      outputGitleaks = execFileSync(binary, ['git', '.', '--no-banner', '--redact'], { encoding: 'utf8', cwd: process.cwd(), stdio: 'pipe' });
      gitleaksOk = true;
      availableGitleaks = true;
      break;
    } catch (e: unknown) {
      const err = e as { code?: string; status?: number; stdout?: string; stderr?: string };
      if (err.code === 'ENOENT') continue;
      const output = (err.stdout ?? '') + (err.stderr ?? '');
      // gitleaks exits with 1 and reports "leaks found: N" when it finds secrets; anything else means it did not run.
      if (err.status === 1 && /leaks found/i.test(output)) availableGitleaks = true;
      outputGitleaks = output || String(e);
      break;
    }
  }

  if (!availableGitleaks) {
    return {
      id: 'S17',
      meta,
      value: 'gitleaks no disponible',
      result: 'FALLA',
      detailError: 'gitleaks no disponible: instale el binario en el PATH o en .tools/.\n' + outputGitleaks,
    };
  }

  if (!gitleaksOk) {
    return {
      id: 'S17',
      meta,
      value: 'hallazgos: secretos detectados',
      result: 'FALLA',
      detailError: outputGitleaks || 'gitleaks encontró posibles secretos',
    };
  }

  return { id: 'S17', meta, value: 'hallazgos: 0', result: 'OK' };
}

function verifyS20(): TableRow {
  const meta = METRIC_TEXT['S20'] ?? '';
  const npmCliPath = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  let output: string;
  try {
    output = execFileSync(process.execPath, [npmCliPath, 'audit', '--json'], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string };
    output = (err.stdout ?? '') + (err.stderr ?? '');
  }

  try {
    const json = JSON.parse(output);
    const vulns = json?.metadata?.vulnerabilities || {};
    const critical = vulns.critical ?? 0;
    const high = vulns.high ?? 0;
    const valueStr = `crit ${critical} · alta ${high}`;
    if (critical + high === 0) {
      return { id: 'S20', meta, value: valueStr, result: 'OK' };
    } else {
      return { id: 'S20', meta, value: valueStr, result: 'FALLA', detailError: output };
    }
  } catch {
    return { id: 'S20', meta, value: 'error parseando audit', result: 'FALLA', detailError: output };
  }
}

function verifyQ2(): TableRow {
  const meta = METRIC_TEXT['Q2'] ?? '';
  const summaryPath = path.join(process.cwd(), 'coverage', 'coverage-summary.json');
  if (!fs.existsSync(summaryPath)) {
    return { id: 'Q2', meta, value: 'sin coverage', result: 'FALLA', detailError: 'No coverage-summary.json' };
  }

  try {
    const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    const totalPct = summary?.total?.lines?.pct ?? 0;
    let domCovered = 0, domTotal = 0, appCovered = 0, appTotal = 0, authCovered = 0, authTotal = 0;
    for (const key of Object.keys(summary)) {
      if (key === 'total') continue;
      const relKey = path.relative(process.cwd(), key).replace(/\\/g, '/');
      const item = summary[key]?.lines;
      if (!item) continue;
      if (relKey.startsWith('src/domain/')) { domCovered += item.covered; domTotal += item.total; }
      else if (relKey.startsWith('src/application/')) { appCovered += item.covered; appTotal += item.total; }
      else if (relKey.startsWith('src/interfaces/http/middlewares/') && (relKey.includes('authentic') || relKey.includes('authoriz'))) {
        authCovered += item.covered; authTotal += item.total;
      }
    }
    const domPct = domTotal > 0 ? (domCovered / domTotal) * 100 : 100;
    const appPct = appTotal > 0 ? (appCovered / appTotal) * 100 : 100;
    const authPct = authTotal > 0 ? (authCovered / authTotal) * 100 : 100;
    const valueStr = `total ${totalPct.toFixed(1)} % · dom ${domPct.toFixed(1)} % · app ${appPct.toFixed(1)} % · auth ${authPct.toFixed(1)} %`;
    let ok = totalPct >= 80;
    if (domTotal > 0 && domPct < 90) ok = false;
    if (appTotal > 0 && appPct < 90) ok = false;
    if (authTotal > 0 && authPct < 90) ok = false;
    return { id: 'Q2', meta, value: valueStr, result: ok ? 'OK' : 'FALLA' };
  } catch (e: unknown) {
    return { id: 'Q2', meta, value: 'error', result: 'FALLA', detailError: String(e) };
  }
}

async function main() {
  const opts = parseArgs();
  const targets: string[] = [];
  const extraVitest: string[] = [];
  const outputFile = `tmp/verify-${Date.now()}.json`;

  if (opts.mode === 'quick') {
    const candidates = ['tests/unit', 'tests/architecture', 'tests/api', 'tests/security'];
    for (const c of candidates) {
      if (fs.existsSync(path.join(process.cwd(), c))) targets.push(c);
    }
    if (opts.cp && fs.existsSync(path.join(process.cwd(), 'tests/integration'))) {
      targets.push('tests/integration');
      extraVitest.push('-t', `PR-${opts.cp}-`);
    }
  } else {
    targets.push('tests');
    extraVitest.push('--coverage');
  }

  // La batería y la carga corren por separado: P7 mide solo la batería, y la carga (tests/load, ~3 min) no entra en la
  // cobertura. vitest.config.ts excluye tests/load salvo con POPPINS_LOAD=1 (el proceso de vitest hereda el entorno).
  const vitestStart = Date.now();
  runVitest(targets, outputFile, extraVitest);
  const vitestMinutes = (Date.now() - vitestStart) / 60_000;
  const loadReportFile = `tmp/verify-load-${Date.now()}.json`;
  let loadMinutes = 0;
  if (opts.mode === 'full' && opts.load) {
    process.env.POPPINS_LOAD = '1';
    const loadStart = Date.now();
    runVitest(['tests/load'], loadReportFile, []);
    loadMinutes = (Date.now() - loadStart) / 60_000;
    delete process.env.POPPINS_LOAD;
  }
  const battery = readReport(outputFile);
  const load = readReport(loadReportFile);
  const tests = [...battery.pruebas, ...load.pruebas];
  const withoutConvention = [...battery.sinConvencion, ...load.sinConvencion];
  const tableRows: TableRow[] = [];

  const totalTests = tests.length;
  const passingTests = tests.filter((p) => p.status === 'passed').length;
  const failingTests = tests.filter((p) => p.status === 'failed').length;
  const skippedTests = tests.filter((p) => p.status === 'skipped').length;
  tableRows.push({
    id: 'Q1',
    meta: METRIC_TEXT['Q1'] ?? '',
    value: `${passingTests}/${totalTests}`,
    result: (failingTests > 0 || skippedTests > 0 || totalTests === 0 || withoutConvention.length > 0) ? 'FALLA' : 'OK',
  });

  tableRows.push(verifyQ3Tsc());
  tableRows.push(verifyQ3Eslint());
  if (opts.mode === 'full') tableRows.push(verifyQ2());
  tableRows.push(verifyS17());
  if (opts.mode === 'full') tableRows.push(verifyS20());

  const quickList = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'S1', 'S2', 'S3', 'S5', 'S6', 'S7'];
  const fullList = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'Q4', 'Q6', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S18', 'S19', 'S21', 'P2', 'P3', 'P4', 'P5', 'P6'];
  if (opts.load) fullList.push('P1');
  const tagsList = opts.mode === 'quick' ? quickList : fullList;

  for (const et of tagsList) {
    const meta = METRIC_TEXT[et] ?? 'Métrica';
    const testsEt = tests.filter((p) => p.tags.includes(et));
    if (testsEt.length === 0) tableRows.push({ id: et, meta, value: '0/0', result: 'PENDIENTE' });
    else {
      const passing = testsEt.filter((p) => p.status === 'passed').length;
      tableRows.push({ id: et, meta, value: `${passing}/${testsEt.length}`, result: passing === testsEt.length ? 'OK' : 'FALLA' });
    }
  }

  // Q5: cada requisito del catálogo que aplica al backend tiene una prueba que pasa; RS-26 se mide con S20.
  if (opts.mode === 'full') {
    const metricsOk = new Set(tableRows.filter((f) => f.result === 'OK').map((f) => f.id));
    const t = traceability(tests, metricsOk);
    const total = t.covered.length + t.missing.length + t.pendingMetrics.length;
    const missing = [...t.missing, ...t.pendingMetrics];
    tableRows.push({
      id: 'Q5', meta: METRIC_TEXT['Q5'] ?? '', value: `${t.covered.length}/${total} requisitos`,
      result: missing.length === 0 ? 'OK' : 'FALLA', ...(missing.length > 0 ? { detailError: `Sin prueba: ${missing.join(', ')}` } : {}),
    });
  }

  // P7: duración de la batería completa (vitest con cobertura), medida aquí; la carga va aparte.
  if (opts.mode === 'full') {
    tableRows.push({
      id: 'P7', meta: METRIC_TEXT['P7'] ?? '',
      value: `${vitestMinutes.toFixed(1)} min${opts.load ? ` (+ carga ${loadMinutes.toFixed(1)} min)` : ''}`,
      result: vitestMinutes <= 15 ? 'OK' : 'FALLA',
    });
  }

  // Detalle de Q1: qué pruebas fallaron, se omitieron o no siguen la convención de nombre.
  const rowQ1 = tableRows.find((f) => f.id === 'Q1');
  if (rowQ1 && rowQ1.result === 'FALLA') {
    const lines = [
      ...tests.filter((p) => p.status !== 'passed').map((p) => `${p.status}: ${p.id} (${p.file}) ${p.error.split('\n')[0] ?? ''}`),
      ...withoutConvention.map((s) => `sin convención: "${s.title}" (${s.file})`),
    ];
    if (totalTests === 0) lines.push('vitest no produjo resultados (revisa tmp/ y que existan pruebas)');
    rowQ1.detailError = lines.join('\n');
  }
  for (const row of tableRows) {
    if (row.result === 'FALLA' && !row.detailError) {
      const testsEt = tests.filter((p) => p.tags.includes(row.id) && p.status !== 'passed');
      if (testsEt.length > 0) row.detailError = testsEt.map((p) => `${p.status}: ${p.id} ${p.error.split('\n')[0] ?? ''}`).join('\n');
    }
  }

  console.log(`${'ID'.padEnd(11)}| ${'Meta'.padEnd(46)}| ${'Valor'.padEnd(48)}| Resultado`);
  for (const row of tableRows) console.log(`${row.id.padEnd(11)}| ${row.meta.padEnd(46)}| ${row.value.padEnd(48)}| ${row.result}`);

  for (const row of tableRows.filter((f) => f.result === 'FALLA' && f.detailError)) {
    console.log(`\n--- ${row.id} ---`);
    console.log((row.detailError ?? '').split('\n').slice(0, 15).join('\n'));
  }

  try {
    for (const a of [outputFile, loadReportFile]) if (fs.existsSync(a)) fs.unlinkSync(a);
  } catch {
    // Si no se puede borrar el reporte temporal no afecta al resultado; queda en tmp/, que está ignorada.
  }
  process.exit(tableRows.some((f) => f.result === 'FALLA') ? 1 : 0);
}

main().catch((e: unknown) => {
  console.error('verify: error inesperado:', e);
  process.exit(1);
});
