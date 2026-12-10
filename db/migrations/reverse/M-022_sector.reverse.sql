-- =====================================================================
--  Reversa de M-022: quita `id_sector` de zonas y direcciones y borra el catálogo de sectores.
--  Las zonas y las direcciones conservan su texto (`zona`, `sector`); se pierde a qué sector del catálogo apuntaban.
-- =====================================================================

begin;

drop index if exists public.ix_direccion_sector;
drop index if exists public.ix_zona_empresa_sector;
alter table public.direccion    drop column if exists id_sector;
alter table public.zona_empresa drop column if exists id_sector;

drop table if exists public.sector;

delete from interno.version_esquema where codigo = 'M-022';

commit;
