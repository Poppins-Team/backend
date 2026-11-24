-- =====================================================================
--  M-005 · Publicar en el canal de la reserva sin condición de evento
--          (ORDEN-CC-BACKEND-1, CP7.3; corrige M-003)
--
--  Problema (visto en CP7.3 el 2026-11-24 contra el proyecto real):
--    la política poppins_reserva_publicar de M-003 exigía
--    realtime.messages.event = 'posicion'. Realtime comprueba el permiso
--    de escritura UNA vez por canal (con el primer mensaje) y lo guarda en
--    caché, sin el nombre del evento: la condición nunca se cumple y el
--    personal asignado no puede publicar nada (channel.send → 'error').
--    La documentación de Supabase solo usa `extension` y realtime.topic()
--    en estas políticas.
--
--  Cambio: la política de publicar queda igual pero sin la condición de
--    evento. Sigue publicando solo el personal asignado, activo, y solo con
--    la reserva en_camino o en_ejecucion (interno.puede_usar_canal_reserva).
--
--  Consecuencia (decisión provisional, ver docs/client-guide.md): el canal
--    ya no puede impedir que el personal asignado mande otro nombre de
--    evento. Las apps solo aceptan `posicion` de otros clientes y, ante
--    `estado` o `cierre`, vuelven a leer GET …/seguimiento (la fuente de
--    verdad es PostgreSQL).
--
--  Requisitos: M-003 aplicada.
--  Cómo aplicarla: pegar completa en el SQL Editor de Supabase (rol postgres).
--  Es idempotente.
--  Reversa: db/migrations/reverse/M-005_realtime_publish_without_event.reverse.sql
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
