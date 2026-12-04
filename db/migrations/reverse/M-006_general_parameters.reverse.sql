-- =====================================================================
--  Reversa de M-006: borra la tabla de parámetros generales.
--  La API vuelve a leer los valores del `.env` solo si se despliega una versión anterior a CO-5; con la versión
--  actual, sin la tabla, la API no puede leer los parámetros.
-- =====================================================================

begin;

drop table if exists interno.parametro;

commit;
