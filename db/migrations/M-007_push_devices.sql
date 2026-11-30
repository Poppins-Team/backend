-- =====================================================================
--  Dispositivos para avisos push
--
--  Propósito: el backend envía los avisos por Firebase Cloud Messaging. Para eso guarda el token de cada dispositivo
--  que la app registra. Es una tabla técnica (no forma parte de las 34 tablas del Diagrama ER).
--
--  Tabla `interno.dispositivo`:
--    · id                 uuid
--    · id_auth            la cuenta de `auth.users` dueña del token (se borra con la cuenta)
--    · token              token de FCM; único: un token pertenece a una sola cuenta a la vez
--    · plataforma         android o ios (el piloto es solo Android)
--    · fecha_creacion     cuándo se registró
--    · fecha_ultimo_uso   la última vez que la app lo registró o se le envió un aviso
--
--  Se borra la fila al cerrar todas las sesiones de la cuenta y cuando FCM responde que el token ya no es válido.
-- =====================================================================

begin;

create table if not exists interno.dispositivo (
  id               uuid primary key default gen_random_uuid(),
  id_auth          uuid not null references auth.users (id) on delete cascade,
  token            text not null,
  plataforma       text not null,
  fecha_creacion   timestamptz not null default now(),
  fecha_ultimo_uso timestamptz not null default now(),
  constraint uq_dispositivo_token unique (token),
  constraint ck_dispositivo_plataforma check (plataforma in ('android', 'ios')),
  constraint ck_dispositivo_token check (length(token) between 1 and 4096)
);

create index if not exists ix_dispositivo_id_auth on interno.dispositivo (id_auth);

revoke all on interno.dispositivo from public, anon, authenticated;
alter table interno.dispositivo enable row level security;
grant select, insert, update, delete on interno.dispositivo to poppins_api;

drop policy if exists api_acceso_dispositivo on interno.dispositivo;
create policy api_acceso_dispositivo on interno.dispositivo
  as permissive for all to poppins_api using (true) with check (true);

commit;
