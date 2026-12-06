-- =====================================================================
--  Reversa de M-012: borra el registro de versiones del esquema. Las demás migraciones siguen aplicadas; solo se
--  pierde la lista de cuáles lo están.
-- =====================================================================

begin;

drop table if exists interno.version_esquema;

commit;
