-- =====================================================================
--  M-002 · Nivel `superadmin` (ORDEN-CC-BACKEND-1, Anexo C; decisiones D-20 y D-21)
--
--  Propósito: la jerarquía de gestión de cuentas (§6.2) tiene como cima el
--  nivel `superadmin`, que no existe en el enum `nivel_permiso_admin` del
--  Diagrama ER v2.1. Agregado por ORDEN-CC-BACKEND-1; actualizar la
--  sección 6 del Diagrama ER.
--
--  Los 4 valores nuevos de `tipo_evento_notificacion` NO van aquí: Randy ya
--  los aplicó con db/reference/poppins_notifications_enum.sql (D-40).
--
--  Cómo aplicarla: pegar en el SQL Editor de Supabase (rol postgres).
--  Es idempotente ("if not exists").
--  Reversa: db/migrations/reverse/M-002_superadmin_level.reverse.sql
--  (PostgreSQL no permite quitar un valor de un enum; la reversa recrea el tipo).
-- =====================================================================

alter type public.nivel_permiso_admin add value if not exists 'superadmin' before 'operaciones';

comment on type public.nivel_permiso_admin is
  'Niveles de administrador. superadmin agregado por ORDEN-CC-BACKEND-1 (M-002); actualizar la sección 6 del Diagrama ER';
