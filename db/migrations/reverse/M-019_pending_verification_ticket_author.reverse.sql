-- =====================================================================
--  Reversa de M-019: quita la unicidad de la verificación pendiente y el CHECK de autor del ticket.
-- =====================================================================

begin;

alter table public.ticket_soporte drop constraint if exists ck_ticket_un_autor;
drop index if exists public.ux_verificacion_personal_pendiente;
drop index if exists public.ux_verificacion_empresa_pendiente;

delete from interno.version_esquema where codigo = 'M-019';

commit;
