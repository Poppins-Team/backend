-- =====================================================================
--  Reversa de M-015: quita las columnas `activo` y `descripcion` (las ofertas pausadas vuelven a ofrecerse) y se niega
--  mientras exista un ticket de tipo `solicitud_categoria`. El valor del enum se queda sin usar: PostgreSQL no permite
--  quitar un valor de un enum.
-- =====================================================================

begin;

do $$
begin
  if exists (select 1 from public.ticket_soporte where tipo = 'solicitud_categoria') then
    raise exception 'Hay tickets de tipo solicitud_categoria: resuélvalos o cámbieles el tipo antes de revertir M-015';
  end if;
end $$;

alter table public.empresa_servicio_adicional drop column if exists activo;
alter table public.servicio_empresa drop constraint if exists ck_servicio_empresa_descripcion;
alter table public.servicio_empresa drop column if exists descripcion;
alter table public.servicio_empresa drop column if exists activo;

delete from interno.version_esquema where codigo = 'M-015';

commit;
