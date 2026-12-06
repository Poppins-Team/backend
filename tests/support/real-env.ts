import fs from 'node:fs';
import { loadConfig, type Config } from '../../src/config/config.js';
import { assertNotMainProject } from './main-project-guard.js';

/** El archivo de entorno de las pruebas: `.env.test` (base local) manda sobre `.env`. */
export function testEnvFile(): string {
  if (fs.existsSync('.env.test')) return '.env.test';
  if (fs.existsSync('.env')) return '.env';
  throw new Error('Las pruebas de integración necesitan el archivo .env.test de la base local (ver .env.test.example)');
}

/**
 * Configuración del entorno de pruebas de integración (§8.1, ORDEN-CC-BACKEND-2 B1). Lee `.env.test` (o `.env`) y
 * aborta con un mensaje claro si apunta al proyecto principal "Database" (`assertNotMainProject`). Nunca imprime
 * valores.
 */
export function realConfig(changes: Partial<Pick<Config, 'logLevel'>> = {}): Config {
  const read: Record<string, string> = {};
  for (const line of fs.readFileSync(testEnvFile(), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1]) read[m[1]] = (m[2] ?? '').replace(/^"(.*)"$/, '$1');
  }
  // La referencia del proyecto principal puede venir del entorno del equipo y no del archivo.
  assertNotMainProject({ ...process.env, ...read });
  const config = loadConfig({ ...read, NODE_ENV: 'test' });
  return { ...config, logLevel: changes.logLevel ?? 'silent' };
}
