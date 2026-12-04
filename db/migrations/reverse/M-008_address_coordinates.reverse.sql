-- =====================================================================
--  Reversa de M-008: quita las coordenadas de la dirección y de la reserva.
--  Se pierden las coordenadas guardadas. La versión actual de la API (CO-8) las lee y las escribe, así que hay que
--  desplegar una versión anterior antes de aplicarla.
-- =====================================================================

begin;

alter table public.reserva drop constraint if exists ck_reserva_coordenadas;
alter table public.reserva drop column if exists direccion_longitud;
alter table public.reserva drop column if exists direccion_latitud;

alter table public.direccion drop constraint if exists ck_direccion_coordenadas;
alter table public.direccion drop column if exists longitud;
alter table public.direccion drop column if exists latitud;

commit;
