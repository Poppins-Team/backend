alter type public.tipo_evento_notificacion add value if not exists 'reserva_cancelada';
alter type public.tipo_evento_notificacion add value if not exists 'reembolso_procesado';
alter type public.tipo_evento_notificacion add value if not exists 'ticket_abierto';
alter type public.tipo_evento_notificacion add value if not exists 'verificacion_pendiente';
-- BACKEND-3 G7 (dic-2026): aviso manual del administrador (POST /admin/notificaciones). Lo aplica Randy en "Database".
alter type public.tipo_evento_notificacion add value if not exists 'aviso_administrador';

comment on type public.tipo_evento_notificacion is
  'Eventos de notificación (Diagrama ER v2.1 §6.2) + reserva_cancelada, reembolso_procesado, ticket_abierto y verificacion_pendiente (agregados para el backend, nov-2026) + aviso_administrador (BACKEND-3 G7, dic-2026)';

-- Verificacion: debe listar los 9 del ER, los 4 de nov-2026, los 2 de M-016 (si ya se aplicó) y aviso_administrador al final.
select enumlabel as valor, enumsortorder as orden
  from pg_enum
 where enumtypid = 'public.tipo_evento_notificacion'::regtype
 order by enumsortorder;