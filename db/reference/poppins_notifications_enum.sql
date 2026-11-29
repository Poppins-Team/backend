alter type public.tipo_evento_notificacion add value if not exists 'reserva_cancelada';
alter type public.tipo_evento_notificacion add value if not exists 'reembolso_procesado';
alter type public.tipo_evento_notificacion add value if not exists 'ticket_abierto';
alter type public.tipo_evento_notificacion add value if not exists 'verificacion_pendiente';

comment on type public.tipo_evento_notificacion is
  'Eventos de notificación (Diagrama ER v2.1 §6.2) + reserva_cancelada, reembolso_procesado, ticket_abierto y verificacion_pendiente (agregados para el backend, nov-2026)';

-- Verificacion: debe listar 13 valores, los 4 nuevos al final.
select enumlabel as valor, enumsortorder as orden
  from pg_enum
 where enumtypid = 'public.tipo_evento_notificacion'::regtype
 order by enumsortorder;