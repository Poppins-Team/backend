-- =====================================================================
--  Reversa de M-011: borra el estado de la pasarela simulada.
--  Antes de aplicarla, poner PAYMENTS_SIMULATOR_STORE=memory (o quitarla): sin la tabla, los pagos fallan.
-- =====================================================================

begin;

drop table if exists interno.pasarela_simulada;

commit;
