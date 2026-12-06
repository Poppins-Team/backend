-- =====================================================================
--  Reversa de M-018: quita la exclusión de cupos solapados. La extensión btree_gist se deja instalada (otras cosas
--  podrían usarla).
-- =====================================================================

begin;

alter table public.cupo drop constraint if exists ex_cupo_sin_solape;

delete from interno.version_esquema where codigo = 'M-018';

commit;
