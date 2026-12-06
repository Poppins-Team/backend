import fs from 'node:fs';
import pg from 'pg';
import { isLoopbackDatabaseUrl } from '../../shared/database-url.js';
import type { Logger } from '../../shared/log.js';

export interface PoolOptions {
  /** Cadena de conexión como `poppins_api` (pooler de Supabase, modo sesión; D-3). */
  url: string;
  /** Ruta al certificado raíz de Supabase. El servidor se verifica siempre contra él (RS-14). */
  caPath: string;
  size: number;
  statementTimeoutMs: number;
  logger: Logger;
  /** CA en texto (`DATABASE_CA`) en lugar de leer `caPath`. */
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
  // Solo una base en loopback sin certificado configurado conecta sin TLS; cualquier otra falla cerrada (RS-14).
  const plain = isLoopbackDatabaseUrl(options.url) && !options.ca && !options.caPath;
  const ca = plain ? '' : (options.ca ?? readCa(options.caPath));
  // El pooler de Supabase no aplica el parámetro de arranque `statement_timeout` (DEF-13-01): se fija por sesión
  // en cada conexión nueva. `onConnect` corre antes de entregar el cliente y pg-pool espera su promesa, así que no
  // queda una consulta encolada detrás de otra (PENDING §2: pg 9 ya no lo permitirá). Si falla, la conexión se
  // descarta y quien la pidió recibe el error: falla cerrada, nunca una conexión sin límite de tiempo (RS-22).
  // Los tipos de @types/pg declaran `onConnect` como `void`, pero pg-pool 3.14 sí espera la promesa.
  const timeout = String(Math.trunc(options.statementTimeoutMs));
  const onConnect = async (client: pg.ClientBase): Promise<void> => {
    try {
      await client.query("select set_config('statement_timeout', $1, false)", [timeout]);
    } catch (err) {
      options.logger.error({ err: { message: (err as Error).message } }, 'could not set statement_timeout');
      throw err;
    }
  };
  const pool = new pg.Pool({
    connectionString: urlWithoutTlsParams(options.url),
    ssl: plain ? false : { ca, rejectUnauthorized: true },
    max: options.size,
    statement_timeout: options.statementTimeoutMs,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'poppins-api',
    onConnect,
  });
  // Un cliente inactivo que pierde la conexión emite 'error' en el pool; sin este manejador el proceso caería.
  pool.on('error', (err) => options.logger.error({ err: { code: (err as { code?: string }).code, message: err.message } }, 'idle pool client error'));
  return pool;
}

function readCa(path: string): string {
  if (!fs.existsSync(path)) {
    throw new Error(`No existe el certificado raíz de la base de datos (DATABASE_CA_PATH=${path}). `
      + 'Donde no se puede subir el archivo (Vercel), define DATABASE_CA con su contenido.');
  }
  return fs.readFileSync(path, 'utf8');
}
