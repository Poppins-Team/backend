-- =====================================================================
--  Reversa de M-005 · vuelve la política de publicar de M-003
--
--  Efecto: la política exige otra vez realtime.messages.event = 'posicion'
--  y, en el proyecto real, el personal vuelve a no poder publicar (ver M-005).
--  Es idempotente.
-- =====================================================================

begin;

drop policy if exists poppins_reserva_publicar on realtime.messages;
create policy poppins_reserva_publicar on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and realtime.messages.event = 'posicion'
    and interno.puede_usar_canal_reserva((select realtime.topic()), true)
  );

commit;
