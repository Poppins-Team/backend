import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { entornoFalso } from '../apoyo/http/app-prueba.js';

/** Arranca `src/servidor.ts` en un proceso aparte y espera la línea "API Poppins escuchando". */
function arrancar(env: Record<string, string>): Promise<{ ms: number; linea: Record<string, unknown> }> {
  return new Promise((resolver, rechazar) => {
    const inicio = Date.now();
    const hijo = spawn(process.execPath, ['--import', 'tsx', 'src/servidor.ts'], {
      env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', POPPINS_SIN_ARCHIVO_ENV: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let salida = '';
    let errores = '';
    const limite = setTimeout(() => {
      hijo.kill();
      rechazar(new Error(`no arrancó en 15 s. stderr: ${errores.slice(0, 500)}`));
    }, 15_000);
    hijo.stdout.on('data', (d: Buffer) => {
      salida += d.toString();
      const linea = salida.split('\n').find((l) => l.includes('API Poppins escuchando'));
      if (linea) {
        clearTimeout(limite);
        const ms = Date.now() - inicio;
        hijo.kill();
        resolver({ ms, linea: JSON.parse(linea) as Record<string, unknown> });
      }
    });
    hijo.stderr.on('data', (d: Buffer) => { errores += d.toString(); });
    hijo.on('exit', (codigo) => {
      if (codigo !== null && codigo !== 0) {
        clearTimeout(limite);
        rechazar(new Error(`salió con ${codigo}. stderr: ${errores.slice(0, 500)}`));
      }
    });
  });
}

/** Ejecuta el servidor con un entorno inválido y devuelve su código y stderr. */
function arrancarInvalido(env: Record<string, string>): Promise<{ codigo: number | null; stderr: string }> {
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, ['--import', 'tsx', 'src/servidor.ts'], {
      env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', POPPINS_SIN_ARCHIVO_ENV: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    hijo.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
    hijo.on('exit', (codigo) => resolver({ codigo, stderr }));
  });
}

describe('arranque', () => {
  it('PR-12-020 · la API arranca y escucha en 5 s o menos [P3]', async () => {
    const { ms, linea } = await arrancar(entornoFalso());
    expect(linea.mensaje).toBe('API Poppins escuchando');
    expect(typeof linea.arranqueMs).toBe('number');
    expect(ms).toBeLessThanOrEqual(5000);
  });

  it('PR-12-021 · con una variable inválida la API no arranca y dice cuál, sin su valor [RS-23, S16]', async () => {
    const { codigo, stderr } = await arrancarInvalido(entornoFalso({ CIFRADO_LLAVE: 'CANARIO-llave' }));
    expect(codigo).toBe(1);
    expect(stderr).toContain('CIFRADO_LLAVE');
    expect(stderr).not.toContain('CANARIO');
  });
});
