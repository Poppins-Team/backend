import fs from 'node:fs';
import pg from 'pg';
import type { Logger } from '../../compartido/log.js';

export interface OpcionesPool {
  /** Cadena de conexión como `poppins_api` (pooler de Supabase, modo sesión; D-3). */
  url: string;
  /** Ruta al certificado raíz de Supabase. El servidor se verifica siempre contra él (RS-14). */
  caRuta: string;
  tamano: number;
  statementTimeoutMs: number;
  logger: Logger;
  /** Solo para pruebas: CA en texto en lugar de leer `caRuta`. */
  ca?: string;
}

/** Parámetros de la URL que podrían cambiar la política TLS; se quitan para que mande el objeto `ssl`. */
const PARAMETROS_TLS = ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'];

function urlSinParametrosTls(url: string): string {
  const u = new URL(url);
  for (const p of PARAMETROS_TLS) u.searchParams.delete(p);
  return u.toString();
}

/**
 * Pool de `pg` (D-3) con TLS verificado contra el CA de Supabase y `statement_timeout`. Sin el CA no arranca:
 * falla cerrada en lugar de conectar sin verificar.
 */
export function crearPool(opciones: OpcionesPool): pg.Pool {
  const ca = opciones.ca ?? leerCa(opciones.caRuta);
  const pool = new pg.Pool({
    connectionString: urlSinParametrosTls(opciones.url),
    ssl: { ca, rejectUnauthorized: true },
    max: opciones.tamano,
    statement_timeout: opciones.statementTimeoutMs,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'poppins-api',
  });
  // El pooler de Supabase no aplica el parámetro de arranque `statement_timeout` (DEF-13-01): se fija por sesión
  // en cada conexión nueva. pg encola las consultas, así que esta corre antes que cualquier otra del cliente.
  const timeout = String(Math.trunc(opciones.statementTimeoutMs));
  pool.on('connect', (cliente) => {
    cliente.query("select set_config('statement_timeout', $1, false)", [timeout]).catch((err: Error) => {
      opciones.logger.error({ err: { message: err.message } }, 'no se pudo fijar statement_timeout');
    });
  });
  // Un cliente inactivo que pierde la conexión emite 'error' en el pool; sin este manejador el proceso caería.
  pool.on('error', (err) => opciones.logger.error({ err: { code: (err as { code?: string }).code, message: err.message } }, 'error en cliente inactivo del pool'));
  return pool;
}

function leerCa(ruta: string): string {
  if (!fs.existsSync(ruta)) {
    throw new Error(`No existe el certificado raíz de la base de datos (DATABASE_CA_RUTA=${ruta})`);
  }
  return fs.readFileSync(ruta, 'utf8');
}
