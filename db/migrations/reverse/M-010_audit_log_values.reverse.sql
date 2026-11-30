-- =====================================================================
--  Reversa de M-010: quita las columnas de valor anterior y valor nuevo de la bitácora y la marca del método de pago.
--  Se pierden los valores guardados en ellas (los cambios de parámetros siguen en la bitácora, sin sus valores).
-- =====================================================================

begin;

alter table public.bitacora_auditoria drop column if exists valor_anterior;
alter table public.bitacora_auditoria drop column if exists valor_nuevo;

alter table public.metodo_pago drop constraint if exists ck_metodo_pago_marca;
alter table public.metodo_pago drop column if exists marca;

commit;
