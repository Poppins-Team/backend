-- =====================================================================
--  POPPINS · Nuevos valores para public.tipo_evento_notificacion
--  Proyecto Supabase: Database (POPPINS)
--
--  Agrega los 4 eventos que el backend necesita para RF-08, RF-09 y RF-13:
--    · reserva_cancelada       → hogar, empresa y personal asignado
--    · reembolso_procesado     → hogar
--    · ticket_abierto          → administradores de soporte y empresa
--    · verificacion_pendiente  → administradores de operaciones
--
--  Cómo usarlo: pegar completo en el SQL Editor y ejecutar.
--  Es idempotente: si un valor ya existe, no hace nada.
--
--  Nota: PostgreSQL no permite quitar valores de un enum sin recrear
--  el tipo. Si alguno sobrara después, se deja sin usar.
-- =====================================================================

alter type public.tipo_evento_notificacion add value if not exists 'reserva_cancelada';
alter type public.tipo_evento_notificacion add value if not exists 'reembolso_procesado';
alter type public.tipo_evento_notificacion add value if not exists 'ticket_abierto';
alter type public.tipo_evento_notificacion add value if not exists 'verificacion_pendiente';

comment on type public.tipo_evento_notificacion is
  'Eventos de notificación (Diagrama ER v2.1 §6.2) + reserva_cancelada, reembolso_procesado, ticket_abierto y verificacion_pendiente (agregados para el backend, nov-2026)';

-- Verificación: debe listar 13 valores, los 4 nuevos al final.
select enumlabel as valor, enumsortorder as orden
  from pg_enum
 where enumtypid = 'public.tipo_evento_notificacion'::regtype
 order by enumsortorder;
