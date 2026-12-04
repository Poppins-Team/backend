-- =====================================================================
--  Reversa de M-001 · Esquema interno
--
--  ATENCIÓN: borra los datos de outbox, consentimiento, intento_pago e
--  idempotencia. Antes de aplicarla en un proyecto con datos reales,
--  exportar interno.consentimiento: es la prueba de aceptación de la
--  política (RN-14, Ley 172-13).
--
--  Aplicar DESPUÉS de la reversa de M-003 (la función de Realtime vive en
--  este esquema). El esquema se borra sin "cascade": si contiene otro objeto,
--  falla y no se aplica nada. Es idempotente.
-- =====================================================================

begin;

drop table if exists interno.idempotencia;
drop table if exists interno.intento_pago;
drop table if exists interno.consentimiento;
drop table if exists interno.outbox;

drop schema if exists interno;

commit;
