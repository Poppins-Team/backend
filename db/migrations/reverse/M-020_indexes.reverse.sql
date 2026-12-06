-- =====================================================================
--  Reversa de M-020: borra los índices (solo afecta el rendimiento).
-- =====================================================================

begin;

drop index if exists public.ix_reserva_personal_estado;
drop index if exists public.ix_ticket_sla;
drop index if exists public.ix_pago_por_liquidar;
drop index if exists interno.ix_parametro_administrador;
drop index if exists public.ix_bitacora_entidad;

delete from interno.version_esquema where codigo = 'M-020';

commit;
