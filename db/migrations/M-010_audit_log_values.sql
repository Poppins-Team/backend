-- =====================================================================
--  M-010 · Valores en la bitácora y marca del método de pago (OC-CC-BACKEND-1, CO-3 y CO-5)
--
--  1. Bitácora (CO-5): la bitácora solo decía quién hizo qué sobre qué entidad. Cuando el superadmin cambia un
--     parámetro general (M-006) hay que saber cuánto valía antes y cuánto vale ahora. Se agregan dos columnas de
--     texto, nulas, a `public.bitacora_auditoria`:
--       · valor_anterior   el valor antes del cambio (nulo si no había valor o la acción no cambia un valor)
--       · valor_nuevo      el valor después del cambio
--     Solo se guardan valores de configuración (porcentajes, minutos, horas): nunca datos personales ni secretos.
--     La bitácora sigue siendo de solo inserción: poppins_api no tiene UPDATE ni DELETE sobre ella.
--
--  2. Marca de la tarjeta (CO-3): el historial de pagos del hogar muestra la marca del método. Se agrega a
--     `public.metodo_pago` la columna `marca` (texto, nula) con un CHECK: visa, mastercard, american_express u otra.
--     No es un dato sensible: va sin cifrar. Los métodos que ya existen quedan sin marca (nula).
--
--  Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación del proyecto.
--
--  Cómo aplicarla: pegar completa en el SQL Editor de Supabase (rol postgres). Es idempotente.
--  Reversa: db/migrations/reverse/M-010_audit_log_values.reverse.sql
-- =====================================================================

begin;

alter table public.bitacora_auditoria add column if not exists valor_anterior text;
alter table public.bitacora_auditoria add column if not exists valor_nuevo text;

comment on column public.bitacora_auditoria.valor_anterior is
  'Valor de configuración antes del cambio (OC-1, M-010). Nunca datos personales ni secretos.';
comment on column public.bitacora_auditoria.valor_nuevo is
  'Valor de configuración después del cambio (OC-1, M-010). Nunca datos personales ni secretos.';

alter table public.metodo_pago add column if not exists marca text;

alter table public.metodo_pago drop constraint if exists ck_metodo_pago_marca;
alter table public.metodo_pago add constraint ck_metodo_pago_marca
  check (marca is null or marca in ('visa', 'mastercard', 'american_express', 'otra'));

comment on column public.metodo_pago.marca is
  'Marca de la tarjeta (OC-1, M-010): visa, mastercard, american_express u otra; nula en transferencias y en métodos anteriores.';

commit;
