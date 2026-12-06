-- =====================================================================
--  M-000b · Unificar el estado de verificación y el CHECK de estado_envio (archivo de la migración del 27-nov-2026)
--
--  Esta migración la aplicó Randy a mano el 2026-11-27 en "Database" (registro de Supabase:
--  `20261127172809 unificar_estado_verificacion_y_check_estado_envio`) y no tenía archivo en el repositorio (DB-008,
--  ORDEN-CC-BACKEND-2 B1.2). Su efecto ya está en `db/reference/poppins_schema.sql`:
--    · personal.estado_verificacion usa el enum `estado_verificacion` (se eliminó `estado_verificacion_personal` y
--      el valor `verificado`);
--    · fn_validar_reserva exige el estado 'aprobada';
--    · notificacion.estado_envio tiene el CHECK ck_notificacion_estado_envio.
--
--  NO se vuelve a ejecutar en "Database". Sirve para reconstruir el esquema en una base nueva (la base local de pruebas)
--  y para que `interno.version_esquema` (M-012) la liste. Es idempotente: sobre un esquema que ya la incluye no cambia nada.
--  Reversa: db/migrations/reverse/M-000b_unify_verification_state.reverse.sql
-- =====================================================================

begin;

alter table public.notificacion drop constraint if exists ck_notificacion_estado_envio;
alter table public.notificacion add constraint ck_notificacion_estado_envio
  check (estado_envio is null or estado_envio in ('enviado', 'silenciado', 'sin_canal', 'error'));

commit;
