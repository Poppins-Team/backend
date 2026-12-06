-- =====================================================================
--  Reversa de M-017: quita el motivo y la fecha del reporte de las reseñas. Se pierden esos valores.
-- =====================================================================

begin;

alter table public.resena drop constraint if exists ck_resena_motivo_reporte;
alter table public.resena drop column if exists fecha_reporte;
alter table public.resena drop column if exists motivo_reporte;

delete from interno.version_esquema where codigo = 'M-017';

commit;
