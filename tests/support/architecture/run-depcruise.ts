import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface Violacion { regla: string; desde: string; hacia: string; }

interface Violation {
  from: string;
  to: string;
  rule: { name: string; severity: string };
}

interface DepcruiseOutput {
  summary: {
    violations: Violation[];
  };
}

export function correrDepcruise(): Violacion[] {
  const ruta = path.join('node_modules', 'dependency-cruiser', 'bin', 'dependency-cruise.mjs');
  let salida = '';
  let errores = '';
  try {
    salida = execFileSync(process.execPath, [ruta, 'src', '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, cwd: path.join(__dirname, '../../..') });
  } catch (e: unknown) {
    // Con violaciones, dependency-cruiser puede salir con código ≠ 0: el JSON sigue en stdout.
    const err = e as { stdout?: string; stderr?: string };
    salida = err.stdout ?? '';
    errores = err.stderr ?? '';
  }
  let parsed: DepcruiseOutput;
  try {
    parsed = JSON.parse(salida) as DepcruiseOutput;
  } catch {
    throw new Error('dependency-cruiser no devolvió JSON válido:\n' + errores.split('\n').slice(0, 10).join('\n'));
  }
  return (parsed.summary?.violations ?? [])
    .filter((v) => v.rule?.severity === 'error')
    .map((v) => ({ regla: v.rule.name, desde: v.from, hacia: v.to }));
}