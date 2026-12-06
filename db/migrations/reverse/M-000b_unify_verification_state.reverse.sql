-- =====================================================================
--  Reversa de M-000b: quita el CHECK de estado_envio. No deshace la unificación del enum (ya forma parte del esquema de
--  referencia y no se puede separar de él).
-- =====================================================================

begin;

alter table public.notificacion drop constraint if exists ck_notificacion_estado_envio;
do $$
begin
  if to_regclass('interno.version_esquema') is not null then
    delete from interno.version_esquema where codigo = 'M-000b';
  end if;
end $$;

commit;
