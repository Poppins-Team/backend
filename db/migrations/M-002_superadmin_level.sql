-- =====================================================================
--  ROL `superadmin`
-- =====================================================================

alter type public.nivel_permiso_admin add value if not exists 'superadmin' before 'operaciones';

comment on type public.nivel_permiso_admin is
  'Niveles de administrador. superadmin agregado por ORDEN-CC-BACKEND-1 (M-002); actualizar la sección 6 del Diagrama ER';
