-- =====================================================================
--  M-016 · Marca de revisión de la reserva y soporte del ciclo de vida (DEC-04, DEC-06, DEC-07; ORDEN-CC-BACKEND-2 B4)
--  (nombre en la orden: M-016_revision_reservas.sql)
--
--  1. `reserva.requiere_revision`, `motivo_revision`, `fecha_revision`: la tarea del worker (reviewOverdueBookings) marca las
--     reservas atrasadas SIN cambiar su estado (DEC-06). La marca se limpia sola cuando la reserva cambia de estado
--     (disparador). Motivos: 'sin_personal_24h', 'sin_recepcion_12h', 'sin_salida_30min', 'excede_duracion', 'personal_forzado'.
--  2. `empresa.fecha_suspension` y `empresa.politica_reservas_suspension` ('mantener' | 'cancelar'): con la política
--     `mantener`, la puerta de acceso deja operar solo las reservas creadas antes de `fecha_suspension` (DEC-04).
--  3. `ticket_soporte.fecha_aviso_sla`: cuándo se avisó que el ticket está por vencer (un aviso por ticket, DEC-07).
--  4. Eventos nuevos de aviso en el enum `tipo_evento_notificacion`: `reserva_requiere_revision` (DEC-06) y
--     `ticket_sla_por_vencer` (DEC-07). PostgreSQL no permite quitar un valor de un enum: la reversa los deja sin usar.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-016_booking_review.reverse.sql
-- =====================================================================

begin;

alter table public.reserva add column if not exists requiere_revision boolean not null default false;
alter table public.reserva add column if not exists motivo_revision text;
alter table public.reserva add column if not exists fecha_revision timestamptz;

alter table public.reserva drop constraint if exists ck_reserva_revision;
alter table public.reserva add constraint ck_reserva_revision
  check ((requiere_revision and motivo_revision is not null and fecha_revision is not null)
      or (not requiere_revision and motivo_revision is null and fecha_revision is null));

create index if not exists ix_reserva_requiere_revision on public.reserva (fecha_revision) where requiere_revision;

-- La marca se limpia sola cuando la reserva avanza de estado (confirmada → en camino, → cancelada, etc.).
create or replace function public.fn_limpiar_revision_reserva()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado_reserva is distinct from old.estado_reserva and new.requiere_revision and old.requiere_revision then
    new.requiere_revision := false;
    new.motivo_revision := null;
    new.fecha_revision := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_reserva_limpiar_revision on public.reserva;
create trigger trg_reserva_limpiar_revision
  before update on public.reserva
  for each row execute function public.fn_limpiar_revision_reserva();

alter table public.empresa add column if not exists fecha_suspension timestamptz;
alter table public.empresa add column if not exists politica_reservas_suspension text;
alter table public.empresa drop constraint if exists ck_empresa_politica_reservas;
alter table public.empresa add constraint ck_empresa_politica_reservas
  check (politica_reservas_suspension is null or politica_reservas_suspension in ('mantener', 'cancelar'));

alter table public.ticket_soporte add column if not exists fecha_aviso_sla timestamptz;

alter type public.tipo_evento_notificacion add value if not exists 'reserva_requiere_revision';
alter type public.tipo_evento_notificacion add value if not exists 'ticket_sla_por_vencer';

comment on column public.reserva.requiere_revision is 'Marcada por el worker o por una suspensión forzada: un humano debe revisarla; no cambia su estado (M-016).';
comment on column public.empresa.fecha_suspension is 'Cuándo se suspendió la empresa; con la política mantener, solo se opera lo creado antes (M-016).';

insert into interno.version_esquema (codigo) values ('M-016') on conflict (codigo) do nothing;

commit;
