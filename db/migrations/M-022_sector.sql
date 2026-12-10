-- =====================================================================
--  M-022 · Catálogo global de sectores (ORDEN-CC-BACKEND-3, G2; DB-005, TRANS-008, DEC-08)
--
--  1. `public.sector`: lista que solo crean y editan los administradores (superadmin y operaciones). Un nombre se repite
--     en otra provincia, no en la misma: índice único sobre `lower(btrim(nombre)), lower(btrim(provincia))`. Un sector
--     en uso no se borra: se desactiva (`activo = false`) y deja de salir en la lista pública.
--  2. `zona_empresa.id_sector` y `direccion.id_sector`, nulos, con referencia al sector (D-4): conviven con el texto
--     libre (`zona`, `sector`) hasta que los tres clientes usen la lista; la comparación une por `id_sector` cuando la
--     zona y la dirección lo tienen, y por el texto normalizado si no.
--
--  No llena `id_sector`: eso lo hace `scripts/sectors-from-text.ts --apply` con la lista que Randy apruebe (G2.3).
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-022_sector.reverse.sql
-- =====================================================================

begin;

create table if not exists public.sector (
  id_sector       uuid primary key default gen_random_uuid(),
  nombre          text not null check (char_length(btrim(nombre)) between 2 and 100),
  provincia       text not null check (char_length(btrim(provincia)) between 2 and 100),
  activo          boolean not null default true,
  fecha_creacion  timestamptz not null default now()
);

create unique index if not exists uq_sector_nombre_provincia on public.sector (lower(btrim(nombre)), lower(btrim(provincia)));
create index if not exists ix_sector_activo_provincia on public.sector (activo, provincia, nombre);

alter table public.sector enable row level security;
grant select, insert, update, delete on public.sector to poppins_api;
drop policy if exists api_acceso_sector on public.sector;
create policy api_acceso_sector on public.sector as permissive for all to poppins_api using (true) with check (true);

alter table public.zona_empresa add column if not exists id_sector uuid references public.sector (id_sector);
alter table public.direccion    add column if not exists id_sector uuid references public.sector (id_sector);
create index if not exists ix_zona_empresa_sector on public.zona_empresa (id_sector) where id_sector is not null;
create index if not exists ix_direccion_sector    on public.direccion (id_sector) where id_sector is not null;

comment on table public.sector is 'Catálogo global de sectores (BACKEND-3, M-022, DEC-08): solo lo editan superadmin y operaciones.';
comment on column public.zona_empresa.id_sector is 'Sector del catálogo (BACKEND-3, M-022); nulo mientras la zona sea solo texto (D-4).';
comment on column public.direccion.id_sector is 'Sector del catálogo (BACKEND-3, M-022); nulo mientras la dirección sea solo texto (D-4).';

insert into interno.version_esquema (codigo) values ('M-022') on conflict (codigo) do nothing;

commit;
