-- =====================================================================
--  Reversa de M-014: quita los nombres congelados de la reserva. Las vistas vuelven a leer el nombre del catálogo vivo.
-- =====================================================================

begin;

drop trigger if exists trg_reserva_adicional_congelar_nombres on public.reserva_servicio_adicional;
drop trigger if exists trg_reserva_congelar_nombres on public.reserva;
drop function if exists public.fn_congelar_nombres_reserva();

alter table public.reserva_servicio_adicional drop column if exists nombre_congelado;
alter table public.reserva drop column if exists categoria_nombre;

delete from interno.version_esquema where codigo = 'M-014';

commit;
