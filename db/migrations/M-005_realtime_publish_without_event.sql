-- =====================================================================
--  Publicar en el canal de la reserva sin condición de evento
--
--  Cambio: la política de publicar queda igual pero sin la condición de
--    evento. Sigue publicando solo el personal asignado, activo, y solo con
--    la reserva en_camino o en_ejecucion (interno.puede_usar_canal_reserva).
-- =====================================================================

begin;

drop policy if exists poppins_reserva_publicar on realtime.messages;
create policy poppins_reserva_publicar on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and interno.puede_usar_canal_reserva((select realtime.topic()), true)
  );

commit;
