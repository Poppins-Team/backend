import fs from 'node:fs';
import { cargarConfiguracion, type Configuracion } from '../../src/configuracion/configuracion.js';

/**
 * Configuración real del proyecto Supabase para las pruebas de integración (§8.1). Lee `.env`; si no existe, la
 * prueba falla con un mensaje claro (no se omite en silencio). Nunca imprime valores.
 */
export function configuracionReal(cambios: Partial<Pick<Configuracion, 'nivelLog'>> = {}): Configuracion {
  if (!fs.existsSync('.env')) {
    throw new Error('Las pruebas de integración necesitan el archivo .env del proyecto (ver .env.ejemplo)');
  }
  const leidas: Record<string, string> = {};
  for (const linea of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (m?.[1]) leidas[m[1]] = (m[2] ?? '').replace(/^"(.*)"$/, '$1');
  }
  const config = cargarConfiguracion({ ...leidas, NODE_ENV: 'test' });
  return { ...config, nivelLog: cambios.nivelLog ?? 'silent' };
}
