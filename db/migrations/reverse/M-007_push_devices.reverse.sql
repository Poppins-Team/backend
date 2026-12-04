-- =====================================================================
--  Reversa de M-007: borra la tabla de dispositivos para avisos push.
--  Con la versión actual de la API (CO-6) sin la tabla, no se pueden registrar dispositivos ni enviar avisos push.
-- =====================================================================

begin;

drop table if exists interno.dispositivo;

commit;
