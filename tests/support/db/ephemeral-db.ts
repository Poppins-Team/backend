import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

/**
 * Base PostgreSQL efímera en memoria (PGlite) para probar las migraciones sin tocar Supabase (CP1.5, paso 2).
 * Simula solo lo que el esquema y las migraciones usan de Supabase: los roles `anon`, `authenticated` y
 * `service_role`, `auth.users` y `auth.uid()`, y `realtime.messages` con `realtime.topic()`.
 */
const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;

  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  -- Igual que en Supabase: el sujeto del JWT de la petición.
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;

  create schema realtime;
  create table realtime.messages (
    id uuid primary key default gen_random_uuid(),
    topic text not null,
    extension text not null,
    payload jsonb,
    event text,
    private boolean default false,
    inserted_at timestamp not null default now(),
    updated_at timestamp not null default now()
  );
  -- Igual que en Supabase: el tema del canal que se está autorizando.
  create function realtime.topic() returns text language sql stable
    as $$ select nullif(current_setting('realtime.topic', true), '') $$;
  grant usage on schema realtime to authenticated;
  grant select, insert on realtime.messages to authenticated;
  -- Como en Supabase: la tabla es de supabase_realtime_admin y viene con RLS activado.
  create role supabase_realtime_admin nologin;
  alter table realtime.messages enable row level security;
  alter table realtime.messages owner to supabase_realtime_admin;
`;

export const SQL_FILES = {
  schema: 'db/reference/poppins_schema.sql',
  notificationsEnum: 'db/reference/poppins_notifications_enum.sql',
  m001: 'db/migrations/M-001_internal_schema.sql',
  m002: 'db/migrations/M-002_superadmin_level.sql',
  m003: 'db/migrations/M-003_realtime_policies.sql',
  m001Reverse: 'db/migrations/reverse/M-001_internal_schema.reverse.sql',
  m002Reverse: 'db/migrations/reverse/M-002_superadmin_level.reverse.sql',
  m003Reverse: 'db/migrations/reverse/M-003_realtime_policies.reverse.sql',
  m004: 'db/migrations/M-004_reported_reviews_still_count.sql',
  m004Reverse: 'db/migrations/reverse/M-004_reported_reviews_still_count.reverse.sql',
  m005: 'db/migrations/M-005_realtime_publish_without_event.sql',
  m005Reverse: 'db/migrations/reverse/M-005_realtime_publish_without_event.reverse.sql',
  m006: 'db/migrations/M-006_general_parameters.sql',
  m006Reverse: 'db/migrations/reverse/M-006_general_parameters.reverse.sql',
  m007: 'db/migrations/M-007_push_devices.sql',
  m007Reverse: 'db/migrations/reverse/M-007_push_devices.reverse.sql',
  m008: 'db/migrations/M-008_address_coordinates.sql',
  m008Reverse: 'db/migrations/reverse/M-008_address_coordinates.reverse.sql',
  m009: 'db/migrations/M-009_arrival_and_start_in_two_steps.sql',
  m009Reverse: 'db/migrations/reverse/M-009_arrival_and_start_in_two_steps.reverse.sql',
  m010: 'db/migrations/M-010_audit_log_values.sql',
  m010Reverse: 'db/migrations/reverse/M-010_audit_log_values.reverse.sql',
  m011: 'db/migrations/M-011_simulated_gateway_state.sql',
  m011Reverse: 'db/migrations/reverse/M-011_simulated_gateway_state.reverse.sql',
  catalogSeed: 'db/seeds/001_catalog.sql',
} as const;

export type SqlFile = keyof typeof SQL_FILES;

export async function applyFile(db: PGlite, file: SqlFile): Promise<void> {
  await db.exec(fs.readFileSync(SQL_FILES[file], 'utf8'));
}

/** Base con el esquema de referencia y el enum de notificaciones aplicados, como está hoy el proyecto real. */
export async function createReferenceDb(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(SUPABASE_STUBS);
  await applyFile(db, 'schema');
  await applyFile(db, 'notificationsEnum');
  return db;
}

/** Ejecuta `fn` como `authenticated` con `auth.uid() = sub` y el tema de canal dado; siempre vuelve a postgres. */
export async function asAuthenticated<T>(db: PGlite, sub: string, topic: string, fn: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('realtime.topic', $2, false)", [sub, topic]);
  await db.exec('set role authenticated');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.exec("select set_config('request.jwt.claim.sub', '', false), set_config('realtime.topic', '', false)");
  }
}
