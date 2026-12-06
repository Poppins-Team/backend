-- =====================================================================
--  Catálogo de categorías
--  Mercado solo residencial: Limpieza Profunda, Limpieza Express y
--  Limpieza por Mudanza. Sin precio ni duración referencial (DEC-17).
--
--  Sirve antes y después de M-013: si la tabla ya tiene `codigo`, `activa` y `orden`, los siembra también.
-- =====================================================================

begin;

do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'categoria_servicio' and column_name = 'codigo') then
    insert into public.categoria_servicio (nombre, descripcion, precio_referencial, duracion_referencial, codigo, orden)
    values
      ('Limpieza Profunda',
       'Limpieza detallada de toda la vivienda, incluidas zonas de difícil acceso.', null, null, 'profunda', 1),
      ('Limpieza Express',
       'Limpieza de mantenimiento rápida de las áreas principales de la vivienda.', null, null, 'express', 2),
      ('Limpieza por Mudanza',
       'Limpieza completa de una vivienda vacía, antes de entrar o después de salir.', null, null, 'mudanza', 3)
    on conflict (nombre) do nothing;
  else
    insert into public.categoria_servicio (nombre, descripcion, precio_referencial, duracion_referencial)
    values
      ('Limpieza Profunda',
       'Limpieza detallada de toda la vivienda, incluidas zonas de difícil acceso.', null, null),
      ('Limpieza Express',
       'Limpieza de mantenimiento rápida de las áreas principales de la vivienda.', null, null),
      ('Limpieza por Mudanza',
       'Limpieza completa de una vivienda vacía, antes de entrar o después de salir.', null, null)
    on conflict (nombre) do nothing;
  end if;
end $$;

commit;
