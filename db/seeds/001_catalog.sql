-- =====================================================================
--  Catálogo de categorías
--  Mercado solo residencial: Limpieza Profunda, Limpieza Express y
--  Limpieza por Mudanza. Sin precio ni duración referencial.
-- =====================================================================

begin;

insert into public.categoria_servicio (nombre, descripcion, precio_referencial, duracion_referencial)
values
  ('Limpieza Profunda',
   'Limpieza detallada de toda la vivienda, incluidas zonas de difícil acceso.',
   null, null),
  ('Limpieza Express',
   'Limpieza de mantenimiento rápida de las áreas principales de la vivienda.',
   null, null),
  ('Limpieza por Mudanza',
   'Limpieza completa de una vivienda vacía, antes de entrar o después de salir.',
   null, null)
on conflict (nombre) do nothing;

commit;
