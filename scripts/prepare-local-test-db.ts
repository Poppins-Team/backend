/**
 * `npm run test:base-local` (ORDEN-CC-BACKEND-2, B1.3): prepara la base LOCAL de pruebas que levanta la Supabase CLI
 * (`npx supabase start`): aplica el esquema de referencia, las migraciones en orden, el rol `poppins_api`, los buckets
 * de Storage y la semilla del catálogo. Después imprime la huella de columnas (Anexo B.1) para compararla con la de
 * "Database".
 *
 *   npm run test:base-local                          prepara la base y muestra la huella
 *   npm run test:base-local -- --fingerprint-only    solo muestra la huella
 *   npm run test:base-local -- --expected <archivo>  compara con un JSON { "public.tabla": "huella" } sacado de Database
 *
 * Se niega a correr contra cualquier base que no esté en este equipo: nunca toca "Database".
 */
import fs from 'node:fs';
import pg from 'pg';
import { isLoopbackDatabaseUrl } from '../src/shared/database-url.js';

export const LOCAL_ADMIN_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
export const LOCAL_API_PASSWORD = 'poppins_local_only';

const BUCKETS = [
  { id: 'documentos-verificacion', mimes: ['application/pdf', 'image/jpeg', 'image/png'] },
  { id: 'evidencias', mimes: ['image/jpeg', 'image/png'] },
  { id: 'perfiles', mimes: ['image/jpeg', 'image/png', 'image/webp'] },
] as const;

/** Anexo B.1 de la orden: huella de las columnas de cada tabla de `public` e `interno`. */
export const FINGERPRINT_SQL = `
  select table_schema || '.' || table_name as tabla,
         left(md5(string_agg(column_name, ',' order by column_name)), 8) as huella
    from information_schema.columns
   where table_schema in ('public', 'interno')
   group by 1 order by 1`;

/** Archivos de `db/migrations/` en el orden en que se aplican (M-000b, M-001, M-002, …). */
export function migrationFiles(dir = 'db/migrations'): string[] {
  const code = (f: string): string => /^(M-\d{3}[a-z]?)_/.exec(f)?.[1] ?? f;
  return fs.readdirSync(dir)
    .filter((f) => /^M-\d{3}[a-z]?_.+\.sql$/.test(f))
    .sort((a, b) => code(a).localeCompare(code(b)));
}

async function tableExists(client: pg.Client, name: string): Promise<boolean> {
  const r = await client.query<{ present: boolean }>('select to_regclass($1) is not null as present', [name]);
  return r.rows[0]?.present === true;
}

async function applied(client: pg.Client): Promise<Set<string>> {
  if (!(await tableExists(client, 'interno.version_esquema'))) return new Set();
  const r = await client.query<{ codigo: string }>('select codigo from interno.version_esquema');
  return new Set(r.rows.map((row) => row.codigo));
}

export async function fingerprint(client: pg.Client): Promise<Record<string, string>> {
  const r = await client.query<{ tabla: string; huella: string }>(FINGERPRINT_SQL);
  return Object.fromEntries(r.rows.map((row) => [row.tabla, row.huella]));
}

export async function prepareLocalDatabase(client: pg.Client, log: (line: string) => void = console.log): Promise<void> {
  if (!(await tableExists(client, 'public.usuario'))) {
    log('esquema de referencia…');
    await client.query(fs.readFileSync('db/reference/poppins_schema.sql', 'utf8'));
    await client.query(fs.readFileSync('db/reference/poppins_notifications_enum.sql', 'utf8'));
  }
  const done = await applied(client);
  for (const file of migrationFiles()) {
    const code = /^(M-\d{3}[a-z]?)_/.exec(file)?.[1] ?? file;
    // Antes de M-012 no hay registro: las migraciones son idempotentes y se vuelven a correr sin riesgo.
    if (done.has(code)) continue;
    log(`migración ${code}…`);
    await client.query(fs.readFileSync(`db/migrations/${file}`, 'utf8'));
  }

  // El rol de la API (M-001 y el esquema lo crean sin acceso): aquí se le da contraseña para conectarse en local.
  await client.query(`alter role poppins_api with login password '${LOCAL_API_PASSWORD}'`);

  for (const bucket of BUCKETS) {
    await client.query(
      `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
       values ($1, $1, false, 5242880, $2)
       on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = $2`,
      [bucket.id, bucket.mimes]);
  }

  // "Solo canales privados" de Realtime (el proyecto real lo tiene activado en el panel): las pruebas M-003 lo esperan.
  // `_realtime.tenants` solo la puede cambiar el rol interno de Supabase (en la pila local, con la misma contraseña).
  const owner = new pg.Client({ host: client.host, port: client.port, database: client.database, user: 'supabase_admin', password: 'postgres' });
  await owner.connect();
  try {
    if (await tableExists(owner, '_realtime.tenants')) await owner.query('update _realtime.tenants set private_only = true');
  } finally {
    await owner.end();
  }

  log('semilla del catálogo…');
  await client.query(fs.readFileSync('db/seeds/001_catalog.sql', 'utf8'));
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const url = process.env.LOCAL_DB_ADMIN_URL ?? LOCAL_ADMIN_URL;
  if (!isLoopbackDatabaseUrl(url)) {
    console.error('test:base-local: solo corre contra una base local (127.0.0.1 o localhost). "Database" no se toca desde aquí.');
    return 1;
  }
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (e) {
    console.error(`test:base-local: no se pudo conectar a la base local (${(e as Error).message}). `
      + '¿Está encendida? Ejecute "npx supabase start" (requiere Docker Desktop).');
    return 1;
  }
  try {
    if (!args.includes('--fingerprint-only')) await prepareLocalDatabase(client);
    const local = await fingerprint(client);
    const expectedIndex = args.indexOf('--expected');
    const expectedFile = expectedIndex >= 0 ? args[expectedIndex + 1] : undefined;
    if (!expectedFile) {
      console.log(JSON.stringify(local, null, 2));
      return 0;
    }
    const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8')) as Record<string, string>;
    const different = [...new Set([...Object.keys(local), ...Object.keys(expected)])]
      .filter((t) => local[t] !== expected[t]);
    if (different.length === 0) {
      console.log(`Huella idéntica en las ${Object.keys(local).length} tablas.`);
      return 0;
    }
    for (const t of different) console.error(`${t}: local=${local[t] ?? '(falta)'} esperado=${expected[t] ?? '(falta)'}`);
    return 1;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && /prepare-local-test-db\.[tj]s$/.test(process.argv[1])) {
  main().then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(`test:base-local: ${(e as Error).message}`);
      process.exit(1);
    },
  );
}
