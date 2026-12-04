import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface Violation { rule: string; from: string; to: string; }

interface DepcruiseViolation {
  from: string;
  to: string;
  rule: { name: string; severity: string };
}

interface DepcruiseOutput {
  summary: {
    violations: DepcruiseViolation[];
  };
}

export function runDepcruise(): Violation[] {
  const binPath = path.join('node_modules', 'dependency-cruiser', 'bin', 'dependency-cruise.mjs');
  let output: string;
  let errors = '';
  try {
    output = execFileSync(process.execPath, [binPath, 'src', '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, cwd: path.join(__dirname, '../../..') });
  } catch (e: unknown) {
    // Con violaciones, dependency-cruiser puede salir con código ≠ 0: el JSON sigue en stdout.
    const err = e as { stdout?: string; stderr?: string };
    output = err.stdout ?? '';
    errors = err.stderr ?? '';
  }
  let parsed: DepcruiseOutput;
  try {
    parsed = JSON.parse(output) as DepcruiseOutput;
  } catch {
    throw new Error('dependency-cruiser no devolvió JSON válido:\n' + errors.split('\n').slice(0, 10).join('\n'));
  }
  return (parsed.summary?.violations ?? [])
    .filter((v) => v.rule?.severity === 'error')
    .map((v) => ({ rule: v.rule.name, from: v.from, to: v.to }));
}