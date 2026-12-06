-- =====================================================================
--  Reversa de M-013: quita el código, el estado y el orden de las categorías y los índices únicos normalizados.
--  Se pierden los códigos y el estado `activa` (las categorías retiradas vuelven a verse).
-- =====================================================================

begin;

drop trigger if exists trg_categoria_codigo_inmutable on public.categoria_servicio;
drop function if exists public.fn_categoria_codigo_inmutable();

drop index if exists public.ux_zona_empresa_normalizada;
drop index if exists public.ux_servicio_adicional_nombre_normalizado;
drop index if exists public.ux_categoria_nombre_normalizado;

alter table public.categoria_servicio drop constraint if exists ck_categoria_codigo;
alter table public.categoria_servicio drop constraint if exists uq_categoria_codigo;
alter table public.categoria_servicio drop column if exists orden;
alter table public.categoria_servicio drop column if exists activa;
alter table public.categoria_servicio drop column if exists codigo;

delete from interno.version_esquema where codigo = 'M-013';

commit;
