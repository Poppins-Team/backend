-- =====================================================================
--  M-008 · Coordenadas de la dirección (OC-CC-BACKEND-1, CO-8, DC-7)
--
--  Propósito: la app deja al hogar marcar un pin en el mapa y el backend puede geocodificar la dirección. Las
--  coordenadas son datos de la dirección (no del personal): se tratan como la dirección completa (RS-18).
--
--  Cambios:
--    1. `public.direccion.latitud` y `longitud` (numeric(9,6), nulas), con CHECK de rango de República Dominicana
--       (latitud 17.3 a 20.0; longitud -72.1 a -68.2) y ambas presentes o ambas nulas.
--    2. `public.reserva.direccion_latitud` y `direccion_longitud`: copia congelada al agendar, con el mismo CHECK.
--
--  Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación del proyecto.
--
--  Cómo aplicarla: pegar en el SQL Editor de Supabase (rol postgres). Es idempotente.
--  Reversa: db/migrations/reverse/M-008_address_coordinates.reverse.sql
-- =====================================================================

begin;

alter table public.direccion add column if not exists latitud  numeric(9,6);
alter table public.direccion add column if not exists longitud numeric(9,6);

alter table public.direccion drop constraint if exists ck_direccion_coordenadas;
alter table public.direccion add constraint ck_direccion_coordenadas check (
  (latitud is null and longitud is null)
  or (latitud is not null and longitud is not null
      and latitud between 17.3 and 20.0 and longitud between -72.1 and -68.2)
);

comment on column public.direccion.latitud is
  'Latitud del pin de la dirección (DC-7), nula si no hay. Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación.';
comment on column public.direccion.longitud is
  'Longitud del pin de la dirección (DC-7), nula si no hay. Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación.';

alter table public.reserva add column if not exists direccion_latitud  numeric(9,6);
alter table public.reserva add column if not exists direccion_longitud numeric(9,6);

alter table public.reserva drop constraint if exists ck_reserva_coordenadas;
alter table public.reserva add constraint ck_reserva_coordenadas check (
  (direccion_latitud is null and direccion_longitud is null)
  or (direccion_latitud is not null and direccion_longitud is not null
      and direccion_latitud between 17.3 and 20.0 and direccion_longitud between -72.1 and -68.2)
);

comment on column public.reserva.direccion_latitud is
  'Copia congelada de la latitud de la dirección al agendar (DC-7). Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación.';
comment on column public.reserva.direccion_longitud is
  'Copia congelada de la longitud de la dirección al agendar (DC-7). Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación.';

commit;
