-- =====================================================================
--  M-012 · Registro de versiones del esquema (DB-008, ORDEN-CC-BACKEND-2 B1.2)
--
--  Las migraciones M-001 a M-011 se aplicaron a mano en "Database" y no quedaron en el registro de Supabase: desde la base
--  no había forma de saber qué versión del esquema tiene un ambiente. Esta tabla técnica lo resuelve:
--
--  Tabla `interno.version_esquema`:
--    · codigo       código de la migración ('M-012'), clave primaria
--    · aplicada_en  cuándo se aplicó
--
--  `poppins_api` solo puede leerla e insertar en ella (no actualiza ni borra). Desde esta migración, cada migración
--  termina con su propio `insert into interno.version_esquema`.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Idempotente.
--  Reversa: db/migrations/reverse/M-012_schema_version.reverse.sql
-- =====================================================================

begin;

create table if not exists interno.version_esquema (
  codigo      text primary key,
  aplicada_en timestamptz not null default now(),
  constraint ck_version_esquema_codigo check (codigo ~ '^M-[0-9]{3}[a-z]?$')
);

revoke all on interno.version_esquema from public, anon, authenticated;
alter table interno.version_esquema enable row level security;
grant select, insert on interno.version_esquema to poppins_api;

drop policy if exists api_lectura_version_esquema on interno.version_esquema;
create policy api_lectura_version_esquema on interno.version_esquema
  as permissive for select to poppins_api using (true);
drop policy if exists api_insercion_version_esquema on interno.version_esquema;
create policy api_insercion_version_esquema on interno.version_esquema
  as permissive for insert to poppins_api with check (true);

-- Las migraciones anteriores ya están aplicadas en "Database" (M-000b es la del 27-nov, sin archivo hasta ahora).
insert into interno.version_esquema (codigo)
values ('M-000b'), ('M-001'), ('M-002'), ('M-003'), ('M-004'), ('M-005'), ('M-006'),
       ('M-007'), ('M-008'), ('M-009'), ('M-010'), ('M-011'), ('M-012')
on conflict (codigo) do nothing;

commit;
