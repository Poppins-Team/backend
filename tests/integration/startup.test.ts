import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { fakeEnvironment } from '../support/http/test-app.js';

/** Arranca `src/server.ts` en un proceso aparte y espera la línea "Poppins API listening". */
function start(env: Record<string, string>): Promise<{ ms: number; linea: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
      env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', POPPINS_NO_ENV_FILE: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let errors = '';
    const limit = setTimeout(() => {
      child.kill();
      reject(new Error(`no arrancó en 15 s. stderr: ${errors.slice(0, 500)}`));
    }, 15_000);
    child.stdout.on('data', (d: Buffer) => {
      output += d.toString();
      const line = output.split('\n').find((l) => l.includes('Poppins API listening'));
      if (line) {
        clearTimeout(limit);
        const ms = Date.now() - startedAt;
        child.kill();
        resolve({ ms, linea: JSON.parse(line) as Record<string, unknown> });
      }
    });
    child.stderr.on('data', (d: Buffer) => { errors += d.toString(); });
    child.on('exit', (code) => {
      if (code !== null && code !== 0) {
        clearTimeout(limit);
        reject(new Error(`salió con ${code}. stderr: ${errors.slice(0, 500)}`));
      }
    });
  });
}

/** Ejecuta el servidor con un entorno inválido y devuelve su código y stderr. */
function startInvalid(env: Record<string, string>): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
      env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', POPPINS_NO_ENV_FILE: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
    child.on('exit', (code) => resolve({ code: code, stderr }));
  });
}

describe('arranque', () => {
  it('PR-12-020 · la API arranca y escucha en 5 s o menos [P3]', async () => {
    const { ms, linea: line } = await start(fakeEnvironment());
    expect(line.msg).toBe('Poppins API listening');
    expect(typeof line.startupMs).toBe('number');
    expect(ms).toBeLessThanOrEqual(5000);
  });

  it('PR-12-021 · con una variable inválida la API no arranca y dice cuál, sin su valor [RS-23, S16]', async () => {
    const { code: code, stderr } = await startInvalid(fakeEnvironment({ ENCRYPTION_KEY: 'CANARIO-llave' }));
    expect(code).toBe(1);
    expect(stderr).toContain('ENCRYPTION_KEY');
    expect(stderr).not.toContain('CANARIO');
  });
});
