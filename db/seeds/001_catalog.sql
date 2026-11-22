-- =====================================================================
--  Semilla 001 · Catálogo de categorías (ORDEN-CC-BACKEND-1, CP1.5)
--
--  Mercado solo residencial (§3.6): Limpieza Profunda, Limpieza Express y
--  Limpieza por Mudanza. Sin precio ni duración referencial: la
--  documentación no los da y cada empresa fija los suyos en servicio_empresa.
--  Las descripciones son provisionales (CC): Randy puede cambiarlas aquí o
--  después desde el panel de administración (CP6.5).
--
--  Cómo aplicarla: pegar en el SQL Editor de Supabase. Es idempotente: si una
--  categoría ya existe (mismo nombre), no la toca.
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
