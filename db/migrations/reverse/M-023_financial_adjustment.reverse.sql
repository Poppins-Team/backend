-- =====================================================================
--  Reversa de M-023: borra la tabla de ajustes de dinero. Se pierden los ajustes (también los ya liquidados, que
--  explican pagos a empresas): se niega mientras haya alguno liquidado. El valor `reserva_reprogramada` de
--  `tipo_evento_notificacion` se queda sin usar (un enum no puede perder valores); se niega mientras haya avisos con él.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.ajuste_financiero') is not null
     and exists (select 1 from public.ajuste_financiero where estado_liquidacion = 'liquidada') then
    raise exception 'Hay ajustes liquidados: explican pagos a empresas y no se pueden perder al revertir M-023';
  end if;
  if exists (select 1 from public.notificacion where tipo_evento::text = 'reserva_reprogramada') then
    raise exception 'Hay avisos de reserva_reprogramada: bórrelos antes de revertir M-023';
  end if;
end $$;

drop table if exists public.ajuste_financiero;

delete from interno.version_esquema where codigo = 'M-023';

commit;
