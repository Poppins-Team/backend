import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { correrVitest, leerReporte } from './support/vitest-json.js';
import { cpADigitos, armarSeccion, regenerarMatriz, regenerarCabecera } from './support/test-record.js';

/** All documentation lives under docs/ (Randy, 2026-11-21). */
const ARCHIVO_POR_DEFECTO = 'docs/advancements/TESTS-PERFORMED.md';

interface OpcionesRegistrar {
  cp: string;
  titulo: string;
  reporte?: string;
  corrida?: string;
  defectos?: string;
  metricas?: string;
  datos?: string;
  /** Incluye tests/load (P1, P2): solo cuando se pide, porque dura más de un minuto y carga el proyecto real. */
  carga: boolean;
  archivo: string;
}

function parsearArgs(): OpcionesRegistrar {
  const args = process.argv.slice(2);
  let cp = '';
  let titulo = '';
  let reporte: string | undefined;
  let corrida: string | undefined;
  let defectos: string | undefined;
  let metricas: string | undefined;
  let datos: string | undefined;
  let archivo = ARCHIVO_POR_DEFECTO;
  let carga = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--cp') { cp = args[i + 1] ?? ''; i++; }
    else if (arg === '--titulo') { titulo = args[i + 1] ?? ''; i++; }
    else if (arg === '--reporte') { reporte = args[i + 1]; i++; }
    else if (arg === '--corrida') { corrida = args[i + 1]; i++; }
    else if (arg === '--defectos') { defectos = args[i + 1]; i++; }
    else if (arg === '--metricas') { metricas = args[i + 1]; i++; }
    else if (arg === '--datos') { datos = args[i + 1]; i++; }
    else if (arg === '--carga') { carga = true; }
    else if (arg === '--archivo') { archivo = args[i + 1] ?? ARCHIVO_POR_DEFECTO; i++; }
  }
  return { cp, titulo, reporte, corrida, defectos, metricas, datos, carga, archivo };
}

function main() {
  const opts = parsearArgs();
  if (!opts.cp || !opts.titulo) { console.error('Error: Faltan argumentos'); process.exit(1); }

  const rutaMd = path.resolve(process.cwd(), opts.archivo);
  if (!fs.existsSync(rutaMd)) { console.error('Error: No existe el archivo'); process.exit(1); }

  const contenidoActual = fs.readFileSync(rutaMd, 'utf8');
  const cp = opts.cp.toUpperCase().startsWith('CP') ? `CP${opts.cp.slice(2)}` : `CP${opts.cp}`;
  const yaRegistrado = contenidoActual.split('\n').some((l) => l.startsWith(`### ${cp} — `));
  if (yaRegistrado) {
    console.error(`${cp} ya está registrado: las secciones no se editan; añade una nota de re-prueba a mano`);
    process.exit(1);
  }

  let textoDefectos = '';
  if (opts.defectos) {
    const rutaDefectos = path.resolve(process.cwd(), opts.defectos);
    if (!fs.existsSync(rutaDefectos)) { console.error(`Error: no existe el archivo de defectos ${opts.defectos}`); process.exit(1); }
    textoDefectos = '\n\n' + fs.readFileSync(rutaDefectos, 'utf8').trim() + '\n';
  }

  let rutaReporteJson = opts.reporte;
  if (!rutaReporteJson) {
    rutaReporteJson = 'tmp/registrar.json';
    // vitest.config.ts excluye tests/load salvo con POPPINS_LOAD=1.
    if (opts.carga) process.env.POPPINS_LOAD = '1';
    correrVitest(['tests'], rutaReporteJson, []);
  }
  const { pruebas } = leerReporte(rutaReporteJson);
  const cpObjetivoDigitos = cpADigitos(opts.cp);
  const pruebasFiltradas = pruebas.filter((p) => p.cp === cpObjetivoDigitos || p.cp === opts.cp.replace(/^CP/i, ''));

  if (pruebasFiltradas.length === 0) { console.error(`Error: no hay pruebas PR-${cpObjetivoDigitos}-… en el reporte`); process.exit(1); }
  const vistos = new Set<string>();
  for (const p of pruebasFiltradas) {
    if (vistos.has(p.id)) { console.error(`Error: ID de prueba repetido: ${p.id}`); process.exit(1); }
    vistos.add(p.id);
  }

  const hashGit = tryGetGitHash();
  const fechaActual = new Date().toISOString().split('T')[0] ?? '2026-11-21';

  const listaPruebasMapeadas = pruebasFiltradas.map((p) => ({
    id: p.id,
    descripcion: p.descripcion,
    etiquetas: p.etiquetas,
    archivo: p.archivo,
    estado: p.estado,
    duracionMs: p.duracionMs,
  }));

  const nuevaSeccion = armarSeccion(
    cp,
    opts.titulo,
    hashGit,
    fechaActual,
    opts.corrida ?? '',
    listaPruebasMapeadas,
    textoDefectos,
    opts.metricas ?? '',
    opts.datos ?? ''
  );

  let contenidoModificado = contenidoActual.trimEnd() + '\n\n' + nuevaSeccion + '\n';
  contenidoModificado = regenerarMatriz(contenidoModificado, pruebas);
  contenidoModificado = regenerarCabecera(contenidoModificado, cp, hashGit, fechaActual);

  fs.writeFileSync(rutaMd, contenidoModificado, 'utf8');
  const pasan = listaPruebasMapeadas.filter((p) => p.estado === 'passed').length;
  console.log(`Registrado ${cp}: ${listaPruebasMapeadas.length} pruebas (${pasan} pasan)`);
  process.exit(0);
}

function tryGetGitHash() {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'HEAD'; }
}

main();
