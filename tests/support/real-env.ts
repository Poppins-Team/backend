import fs from 'node:fs';
import { loadConfig, type Config } from '../../src/config/config.js';

/**
 * Configuración real del proyecto Supabase para las pruebas de integración (§8.1). Lee `.env`; si no existe, la
 * prueba falla con un mensaje claro (no se omite en silencio). Nunca imprime valores.
 */
export function realConfig(changes: Partial<Pick<Config, 'logLevel'>> = {}): Config {
  if (!fs.existsSync('.env')) {
    throw new Error('Las pruebas de integración necesitan el archivo .env del proyecto (ver .env.example)');
  }
  const read: Record<string, string> = {};
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1]) read[m[1]] = (m[2] ?? '').replace(/^"(.*)"$/, '$1');
  }
  const config = loadConfig({ ...read, NODE_ENV: 'test' });
  return { ...config, logLevel: changes.logLevel ?? 'silent' };
}
