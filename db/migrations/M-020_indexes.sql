-- =====================================================================
--  M-020 · Índices recomendados (DB-014; ORDEN-CC-BACKEND-2 B5.12)
--  (nombre en la orden: M-020_indices.sql)
--
--    · bitacora_auditoria (entidad_afectada, id_entidad_afectada, fecha_creacion desc)   historial de un registro (WEB-013)
--    · interno.parametro (id_administrador)                                                asesor de Supabase (llave foránea)
--    · pago (estado_liquidacion) where estado = 'aprobado'                                 liquidaciones y "por liquidar"
--    · ticket_soporte (estado_ticket, sla_vencimiento)                                     filtro y aviso de SLA
--    · reserva (id_personal, estado_reserva) where id_personal is not null                 asignaciones activas del personal
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-020_indexes.reverse.sql
-- =====================================================================

begin;

create index if not exists ix_bitacora_entidad on public.bitacora_auditoria (entidad_afectada, id_entidad_afectada, fecha_creacion desc);
create index if not exists ix_parametro_administrador on interno.parametro (id_administrador);
create index if not exists ix_pago_por_liquidar on public.pago (estado_liquidacion) where estado = 'aprobado';
create index if not exists ix_ticket_sla on public.ticket_soporte (estado_ticket, sla_vencimiento);
create index if not exists ix_reserva_personal_estado on public.reserva (id_personal, estado_reserva) where id_personal is not null;

insert into interno.version_esquema (codigo) values ('M-020') on conflict (codigo) do nothing;

commit;
