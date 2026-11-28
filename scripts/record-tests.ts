import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runVitest, readReport } from './support/vitest-json.js';
import { cpToDigits, buildSection, regenerateMatrix, regenerateHeader } from './support/test-record.js';

/** All documentation lives under docs/ (Randy, 2026-11-21). */
const DEFAULT_FILE = 'docs/advancements/TESTS-PERFORMED.md';

interface RecordOptions {
  cp: string;
  title: string;
  report?: string;
  run?: string;
  defects?: string;
  metrics?: string;
  data?: string;
  /** Incluye tests/load (P1, P2): solo cuando se pide, porque dura más de un minuto y carga el proyecto real. */
  load: boolean;
  file: string;
}

function parseArgs(): RecordOptions {
  const args = process.argv.slice(2);
  let cp = '';
  let title = '';
  let report: string | undefined;
  let run: string | undefined;
  let defects: string | undefined;
  let metrics: string | undefined;
  let data: string | undefined;
  let file = DEFAULT_FILE;
  let load = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--cp') { cp = args[i + 1] ?? ''; i++; }
    else if (arg === '--title') { title = args[i + 1] ?? ''; i++; }
    else if (arg === '--report') { report = args[i + 1]; i++; }
    else if (arg === '--run') { run = args[i + 1]; i++; }
    else if (arg === '--defects') { defects = args[i + 1]; i++; }
    else if (arg === '--metrics') { metrics = args[i + 1]; i++; }
    else if (arg === '--data') { data = args[i + 1]; i++; }
    else if (arg === '--load') { load = true; }
    else if (arg === '--file') { file = args[i + 1] ?? DEFAULT_FILE; i++; }
  }
  return { cp, title, report, run, defects, metrics, data, load, file };
}

function main() {
  const opts = parseArgs();
  if (!opts.cp || !opts.title) { console.error('Error: Faltan argumentos'); process.exit(1); }

  const mdPath = path.resolve(process.cwd(), opts.file);
  if (!fs.existsSync(mdPath)) { console.error('Error: No existe el archivo'); process.exit(1); }

  const currentContent = fs.readFileSync(mdPath, 'utf8');
  const cp = opts.cp.toUpperCase().startsWith('CP') ? `CP${opts.cp.slice(2)}` : `CP${opts.cp}`;
  const alreadyRecorded = currentContent.split('\n').some((l) => l.startsWith(`### ${cp} — `));
  if (alreadyRecorded) {
    console.error(`${cp} ya está registrado: las secciones no se editan; añade una nota de re-prueba a mano`);
    process.exit(1);
  }

  let defectsText = '';
  if (opts.defects) {
    const defectsPath = path.resolve(process.cwd(), opts.defects);
    if (!fs.existsSync(defectsPath)) { console.error(`Error: no existe el archivo de defectos ${opts.defects}`); process.exit(1); }
    defectsText = '\n\n' + fs.readFileSync(defectsPath, 'utf8').trim() + '\n';
  }

  let jsonReportPath = opts.report;
  if (!jsonReportPath) {
    jsonReportPath = 'tmp/registrar.json';
    // vitest.config.ts excluye tests/load salvo con POPPINS_LOAD=1.
    if (opts.load) process.env.POPPINS_LOAD = '1';
    runVitest(['tests'], jsonReportPath, []);
  }
  const { pruebas: tests } = readReport(jsonReportPath);
  const targetCpDigits = cpToDigits(opts.cp);
  const filteredTests = tests.filter((p) => p.cp === targetCpDigits || p.cp === opts.cp.replace(/^CP/i, ''));

  if (filteredTests.length === 0) { console.error(`Error: no hay pruebas PR-${targetCpDigits}-… en el reporte`); process.exit(1); }
  const seen = new Set<string>();
  for (const p of filteredTests) {
    if (seen.has(p.id)) { console.error(`Error: ID de prueba repetido: ${p.id}`); process.exit(1); }
    seen.add(p.id);
  }

  const hashGit = tryGetGitHash();
  const currentDate = new Date().toISOString().split('T')[0] ?? '2026-11-21';

  const mappedTestsList = filteredTests.map((p) => ({
    id: p.id,
    descripcion: p.description,
    etiquetas: p.tags,
    archivo: p.file,
    estado: p.status,
    duracionMs: p.durationMs,
  }));

  const newSection = buildSection(
    cp,
    opts.title,
    hashGit,
    currentDate,
    opts.run ?? '',
    mappedTestsList,
    defectsText,
    opts.metrics ?? '',
    opts.data ?? ''
  );

  let modifiedContent = currentContent.trimEnd() + '\n\n' + newSection + '\n';
  modifiedContent = regenerateMatrix(modifiedContent, tests);
  modifiedContent = regenerateHeader(modifiedContent, cp, hashGit, currentDate);

  fs.writeFileSync(mdPath, modifiedContent, 'utf8');
  const passing = mappedTestsList.filter((p) => p.estado === 'passed').length;
  console.log(`Registrado ${cp}: ${mappedTestsList.length} pruebas (${passing} pasan)`);
  process.exit(0);
}

function tryGetGitHash() {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'HEAD'; }
}

main();
