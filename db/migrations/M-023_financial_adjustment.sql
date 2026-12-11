-- =====================================================================
--  M-023 · Ajustes de dinero y aviso de reprogramación (ORDEN-CC-BACKEND-3 G8)
--  (nombre en la orden: M-023_ajuste_financiero.sql)
--
--  1. `public.ajuste_financiero`: cargo o abono a una empresa, con o sin reserva, que crea un administrador de finanzas
--     (o superadmin) para corregir dinero sin editar lo que ya ocurrió (§3.5). Sigue la misma idea de liquidación que
--     `pago`: nace `por_liquidar` y pasa a `liquidada` con la siguiente liquidación de su empresa. Un cargo descuenta del
--     neto que se le paga a la empresa; un abono lo suma. Uno no liquidado se anula (`anulado = true`); uno liquidado ya
--     no (CHECK `ck_ajuste_anulado_no_liquidado`, segunda barrera después del caso de uso). Nunca se borra.
--  2. Valor `reserva_reprogramada` en `tipo_evento_notificacion` (decisión de Randy sobre la consulta 7 de G6): el aviso
--     de la reprogramación (D-3) deja de guardarse como `reserva_confirmada`. PostgreSQL no permite quitar un valor de
--     un enum: la reversa lo deja sin usar.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-023_financial_adjustment.reverse.sql
-- =====================================================================

begin;

create table if not exists public.ajuste_financiero (
  id_ajuste           uuid primary key default gen_random_uuid(),
  id_empresa          uuid not null references public.empresa (id_empresa),
  id_reserva          uuid null references public.reserva (id_reserva),
  tipo                text not null check (tipo in ('cargo', 'abono')),
  monto               numeric(12,2) not null check (monto > 0),
  motivo              text not null check (char_length(btrim(motivo)) between 5 and 500),
  id_administrador    uuid not null references public.administrador (id_administrador),
  estado_liquidacion  public.estado_liquidacion not null default 'por_liquidar',
  fecha_liquidacion   timestamptz,
  anulado             boolean not null default false,
  fecha_creacion      timestamptz not null default now(),
  constraint ck_ajuste_anulado_no_liquidado check (not (anulado and estado_liquidacion = 'liquidada'))
);

-- La liquidación busca los pendientes de cada empresa; la lista filtra por empresa y fecha.
create index if not exists ix_ajuste_pendiente_empresa on public.ajuste_financiero (id_empresa)
  where estado_liquidacion = 'por_liquidar' and not anulado;
create index if not exists ix_ajuste_empresa_fecha on public.ajuste_financiero (id_empresa, fecha_creacion desc);
create index if not exists ix_ajuste_fecha on public.ajuste_financiero (fecha_creacion);
create index if not exists ix_ajuste_reserva on public.ajuste_financiero (id_reserva) where id_reserva is not null;

alter table public.ajuste_financiero enable row level security;
-- Mismos permisos que `pago`: que un ajuste nunca se borre lo garantiza la API (no hay ruta ni repositorio que borre);
-- `delete` solo lo usa la limpieza de las pruebas en la base local.
grant select, insert, update, delete on public.ajuste_financiero to poppins_api;
drop policy if exists api_acceso_ajuste_financiero on public.ajuste_financiero;
create policy api_acceso_ajuste_financiero on public.ajuste_financiero as permissive for all to poppins_api using (true) with check (true);

comment on table public.ajuste_financiero is
  'Cargos y abonos a una empresa (BACKEND-3, M-023): se liquidan con la siguiente liquidación de la empresa; uno liquidado no se anula; nunca se borra.';
comment on column public.ajuste_financiero.tipo is 'cargo: descuenta del neto que se le paga a la empresa; abono: lo suma.';
comment on column public.ajuste_financiero.motivo is 'El motivo que escribió el administrador al crearlo (§3.4).';

alter type public.tipo_evento_notificacion add value if not exists 'reserva_reprogramada';

insert into interno.version_esquema (codigo) values ('M-023') on conflict (codigo) do nothing;

commit;
