import fs from 'node:fs';
import pg from 'pg';
import type { Logger } from '../../shared/log.js';

export interface PoolOptions {
  /** Cadena de conexión como `poppins_api` (pooler de Supabase, modo sesión; D-3). */
  url: string;
  /** Ruta al certificado raíz de Supabase. El servidor se verifica siempre contra él (RS-14). */
  pathCa: string;
  size: number;
  statementTimeoutMs: number;
  logger: Logger;
  /** Solo para pruebas: CA en texto en lugar de leer `caPath`. */
  ca?: string;
}

/** Parámetros de la URL que podrían cambiar la política TLS; se quitan para que mande el objeto `ssl`. */
const TLS_PARAMS = ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'];

function urlWithoutTlsParams(url: string): string {
  const u = new URL(url);
  for (const p of TLS_PARAMS) u.searchParams.delete(p);
  return u.toString();
}

/**
 * Pool de `pg` (D-3) con TLS verificado contra el CA de Supabase y `statement_timeout`. Sin el CA no arranca:
 * falla cerrada en lugar de conectar sin verificar.
 */
export function createPool(options: PoolOptions): pg.Pool {
  const ca = options.ca ?? readCa(options.pathCa);
  const pool = new pg.Pool({
    connectionString: urlWithoutTlsParams(options.url),
    ssl: { ca, rejectUnauthorized: true },
    max: options.size,
    statement_timeout: options.statementTimeoutMs,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'poppins-api',
  });
  // El pooler de Supabase no aplica el parámetro de arranque `statement_timeout` (DEF-13-01): se fija por sesión
  // en cada conexión nueva. pg encola las consultas, así que esta corre antes que cualquier otra del cliente.
  const timeout = String(Math.trunc(options.statementTimeoutMs));
  pool.on('connect', (client) => {
    client.query("select set_config('statement_timeout', $1, false)", [timeout]).catch((err: Error) => {
      options.logger.error({ err: { message: err.message } }, 'could not set statement_timeout');
    });
  });
  // Un cliente inactivo que pierde la conexión emite 'error' en el pool; sin este manejador el proceso caería.
  pool.on('error', (err) => options.logger.error({ err: { code: (err as { code?: string }).code, message: err.message } }, 'idle pool client error'));
  return pool;
}

function readCa(path: string): string {
  if (!fs.existsSync(path)) {
    throw new Error(`No existe el certificado raíz de la base de datos (DATABASE_CA_PATH=${path})`);
  }
  return fs.readFileSync(path, 'utf8');
}
