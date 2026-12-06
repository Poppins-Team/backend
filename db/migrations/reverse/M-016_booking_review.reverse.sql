-- =====================================================================
--  Reversa de M-016: quita la marca de revisión de la reserva, los datos de suspensión de la empresa y el aviso de SLA.
--  Se pierden esos valores. Los dos valores nuevos de `tipo_evento_notificacion` se quedan sin usar (un enum no puede
--  perder valores); se niega mientras haya avisos con esos tipos.
-- =====================================================================

begin;

do $$
begin
  if exists (select 1 from public.notificacion where tipo_evento::text in ('reserva_requiere_revision', 'ticket_sla_por_vencer')) then
    raise exception 'Hay avisos de reserva_requiere_revision o ticket_sla_por_vencer: bórrelos antes de revertir M-016';
  end if;
end $$;

alter table public.ticket_soporte drop column if exists fecha_aviso_sla;

alter table public.empresa drop constraint if exists ck_empresa_politica_reservas;
alter table public.empresa drop column if exists politica_reservas_suspension;
alter table public.empresa drop column if exists fecha_suspension;

drop trigger if exists trg_reserva_limpiar_revision on public.reserva;
drop function if exists public.fn_limpiar_revision_reserva();
drop index if exists public.ix_reserva_requiere_revision;
alter table public.reserva drop constraint if exists ck_reserva_revision;
alter table public.reserva drop column if exists fecha_revision;
alter table public.reserva drop column if exists motivo_revision;
alter table public.reserva drop column if exists requiere_revision;

delete from interno.version_esquema where codigo = 'M-016';

commit;
