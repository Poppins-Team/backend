-- =====================================================================
--  M-001 · Esquema `interno` (ORDEN-CC-BACKEND-1, Anexo C; decisión D-23)
--
--  Propósito: tablas técnicas que no forman parte del modelo de negocio
--  (las 34 tablas del Diagrama ER v2.1 no se tocan):
--    · outbox          eventos que el worker publica después del commit (D-16, CP7.2)
--    · consentimiento  aceptación de la política de privacidad (RN-14, RS-17)
--    · intento_pago    cada intento contra la pasarela, para límites y conciliación (D-25, RS-20)
--    · idempotencia    respuestas guardadas por clave de idempotencia (RS-20)
--
--  Seguridad (RS-24):
--    · RLS activado en las 4 tablas.
--    · anon y authenticated: sin privilegios ni políticas.
--    · poppins_api: SELECT, INSERT, UPDATE y DELETE; en consentimiento solo
--      SELECT e INSERT (la aceptación no se edita ni se borra).
--    · El esquema no se agrega a "Exposed schemas" de la Data API.
--
--  Cómo aplicarla: pegar completa en el SQL Editor de Supabase (rol postgres).
--  Es idempotente: se puede ejecutar más de una vez sin error ni cambios.
--  Reversa: db/migrations/reverse/M-001_internal_schema.reverse.sql
-- =====================================================================

begin;

create schema if not exists interno;
comment on schema interno is 'Poppins · tablas técnicas del backend (M-001, D-23). No se expone en la Data API.';

-- Nadie más que poppins_api entra al esquema.
revoke all on schema interno from public;
revoke all on schema interno from anon, authenticated;
grant usage on schema interno to poppins_api;

-- ---------------------------------------------------------------------
-- outbox: payload mínimo, sin datos sensibles (RS-22). Lo inserta cualquier
-- caso de uso dentro de su transacción; solo el worker lo marca.
-- ---------------------------------------------------------------------
create table if not exists interno.outbox (
  id                 uuid primary key default gen_random_uuid(),
  tipo_evento        text not null,
  agregado           text not null,
  id_agregado        uuid not null,
  payload            jsonb not null default '{}'::jsonb,
  estado             text not null default 'pendiente',
  intentos           integer not null default 0,
  proximo_intento    timestamptz not null default now(),
  ultimo_error       text,
  fecha_creacion     timestamptz not null default now(),
  fecha_publicacion  timestamptz,
  constraint ck_outbox_estado   check (estado in ('pendiente', 'publicado', 'error')),
  constraint ck_outbox_intentos check (intentos >= 0)
);

create index if not exists ix_outbox_estado_proximo on interno.outbox (estado, proximo_intento);

-- ---------------------------------------------------------------------
-- consentimiento: si se borra la credencial de Auth, la constancia queda
-- con id_auth nulo (Ley 172-13: prueba de la aceptación).
-- ---------------------------------------------------------------------
create table if not exists interno.consentimiento (
  id                uuid primary key default gen_random_uuid(),
  id_auth           uuid references auth.users (id) on delete set null,
  rol               text not null,
  version_politica  text not null,
  canal             text not null,
  ip                inet,
  fecha_aceptacion  timestamptz not null default now(),
  constraint ck_consentimiento_rol check (rol in ('hogar', 'responsable', 'personal', 'administrador'))
);

create index if not exists ix_consentimiento_auth on interno.consentimiento (id_auth);

-- ---------------------------------------------------------------------
-- intento_pago: máximo 3 por reserva y 5 por cuenta por hora (D-25).
-- ---------------------------------------------------------------------
create table if not exists interno.intento_pago (
  id                      uuid primary key default gen_random_uuid(),
  id_reserva              uuid not null references public.reserva (id_reserva) on delete restrict,
  id_usuario              uuid not null references public.usuario (id_usuario) on delete restrict,
  referencia_transaccion  text unique,
  clave_idempotencia      text not null unique,
  resultado               text not null default 'pendiente',
  motivo                  text,
  fecha_creacion          timestamptz not null default now(),
  constraint ck_intento_pago_resultado check (resultado in ('pendiente', 'aprobado', 'rechazado', 'sin_respuesta'))
);

create index if not exists ix_intento_pago_reserva       on interno.intento_pago (id_reserva);
-- También sirve de índice de la FK id_usuario (columna inicial).
create index if not exists ix_intento_pago_usuario_fecha on interno.intento_pago (id_usuario, fecha_creacion);

-- ---------------------------------------------------------------------
-- idempotencia: si se borra la credencial, sus respuestas guardadas se van
-- con ella (son un caché técnico, no un registro de negocio).
-- ---------------------------------------------------------------------
create table if not exists interno.idempotencia (
  clave           text not null,
  id_auth         uuid not null references auth.users (id) on delete cascade,
  ruta            text not null,
  hash_cuerpo     text not null,
  respuesta       jsonb not null,
  codigo_http     smallint not null,
  fecha_creacion  timestamptz not null default now(),
  expira          timestamptz not null,
  constraint pk_idempotencia primary key (clave, id_auth, ruta),
  constraint ck_idempotencia_codigo check (codigo_http between 100 and 599)
);

create index if not exists ix_idempotencia_auth   on interno.idempotencia (id_auth);
create index if not exists ix_idempotencia_expira on interno.idempotencia (expira);

-- ---------------------------------------------------------------------
-- Privilegios y RLS (RS-24)
-- ---------------------------------------------------------------------
revoke all on all tables in schema interno from public, anon, authenticated;
alter default privileges in schema interno revoke all on tables    from public, anon, authenticated;
alter default privileges in schema interno revoke all on sequences from public, anon, authenticated;
alter default privileges in schema interno revoke all on functions from public, anon, authenticated;

alter table interno.outbox         enable row level security;
alter table interno.consentimiento enable row level security;
alter table interno.intento_pago   enable row level security;
alter table interno.idempotencia   enable row level security;

grant select, insert, update, delete on interno.outbox       to poppins_api;
grant select, insert, update, delete on interno.intento_pago to poppins_api;
grant select, insert, update, delete on interno.idempotencia to poppins_api;
grant select, insert                 on interno.consentimiento to poppins_api;

-- create policy no admite "if not exists": se borra y se crea para que la migración sea idempotente.
drop policy if exists api_acceso_outbox on interno.outbox;
create policy api_acceso_outbox on interno.outbox
  as permissive for all to poppins_api using (true) with check (true);

drop policy if exists api_acceso_intento_pago on interno.intento_pago;
create policy api_acceso_intento_pago on interno.intento_pago
  as permissive for all to poppins_api using (true) with check (true);

drop policy if exists api_acceso_idempotencia on interno.idempotencia;
create policy api_acceso_idempotencia on interno.idempotencia
  as permissive for all to poppins_api using (true) with check (true);

drop policy if exists api_consentimiento_lectura on interno.consentimiento;
create policy api_consentimiento_lectura on interno.consentimiento
  for select to poppins_api using (true);

drop policy if exists api_consentimiento_insercion on interno.consentimiento;
create policy api_consentimiento_insercion on interno.consentimiento
  for insert to poppins_api with check (true);

comment on table interno.outbox         is 'M-001 · eventos para el worker; payload mínimo sin datos sensibles (RS-22)';
comment on table interno.consentimiento is 'M-001 · aceptación de la política (RN-14, RS-17); poppins_api solo SELECT e INSERT';
comment on table interno.intento_pago   is 'M-001 · intentos contra la pasarela (D-25, RS-20)';
comment on table interno.idempotencia   is 'M-001 · respuestas guardadas por clave de idempotencia (RS-20)';

commit;
