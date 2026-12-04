-- =====================================================================
--  M-009 · Llegada e inicio de la limpieza en dos pasos (OC-CC-BACKEND-1, CO-2, DC-5)
--
--  Propósito: hasta ahora `registrar-llegada` guardaba la llegada y el inicio en un solo paso
--  (`hora_inicio_real`). La operación en campo (RF-11) se hace en dos: el personal registra que llegó
--  (`hora_llegada_real`, la reserva sigue `en_camino`) y después confirma que empieza la limpieza
--  (`hora_inicio_real`, la reserva pasa a `en_ejecucion`).
--
--  Cambios:
--    1. `public.reserva.hora_llegada_real` (timestamptz, nula).
--    2. Las reservas que ya tenían `hora_inicio_real` y no llegada toman `hora_llegada_real = hora_inicio_real`
--       (antes la llegada y el inicio se registraban juntos).
--    3. CHECK `ck_reserva_llegada_inicio`: `hora_inicio_real` es nula, o `hora_llegada_real` no es nula y
--       `hora_inicio_real >= hora_llegada_real`.
--    4. `fn_validar_reserva`: una reserva no está `en_ejecucion` sin `hora_llegada_real`. El resto de la función
--       es idéntico al del Diagrama ER v2.1.
--  `evento_seguimiento` no cambia: ya trae los hitos `llegada` e `inicio_limpieza` por separado.
--
--  Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación del proyecto.
--
--  Cómo aplicarla: pegar en el SQL Editor de Supabase (rol postgres). Es idempotente.
--  Reversa: db/migrations/reverse/M-009_arrival_and_start_in_two_steps.reverse.sql
-- =====================================================================

begin;

alter table public.reserva add column if not exists hora_llegada_real timestamptz;

comment on column public.reserva.hora_llegada_real is
  'Hora en que el personal registró su llegada al domicilio (DC-5). Agregado por OC-CC-BACKEND-1; documentar en el Diagrama Entidad-Relación.';

update public.reserva
   set hora_llegada_real = hora_inicio_real
 where hora_inicio_real is not null and hora_llegada_real is null;

alter table public.reserva drop constraint if exists ck_reserva_llegada_inicio;
alter table public.reserva add constraint ck_reserva_llegada_inicio
  check (hora_inicio_real is null or (hora_llegada_real is not null and hora_inicio_real >= hora_llegada_real));

create or replace function public.fn_validar_reserva()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_empresa_cupo      uuid;
  v_empresa_personal  uuid;
  v_estado_personal   public.estado_verificacion;
  v_empresa_resp      uuid;
begin
  if tg_op = 'INSERT' or new.id_cupo is distinct from old.id_cupo then
    select c.id_empresa into v_empresa_cupo
      from public.cupo c where c.id_cupo = new.id_cupo;
    if v_empresa_cupo is distinct from new.id_empresa then
      raise exception 'El cupo % no pertenece a la empresa de la reserva', new.id_cupo
        using errcode = 'check_violation';
    end if;
  end if;

  if new.id_personal is not null
     and (tg_op = 'INSERT' or new.id_personal is distinct from old.id_personal) then
    select z.id_empresa, p.estado_verificacion
      into v_empresa_personal, v_estado_personal
      from public.personal p
      join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
     where p.id_personal = new.id_personal;

    if v_empresa_personal is distinct from new.id_empresa then
      raise exception 'El personal % no pertenece a la empresa de la reserva', new.id_personal
        using errcode = 'check_violation';
    end if;
    if v_estado_personal is distinct from 'aprobada' then
      raise exception 'Solo el personal con verificación aprobada puede asignarse (RN-04)'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.id_responsable is not null
     and (tg_op = 'INSERT' or new.id_responsable is distinct from old.id_responsable) then
    select r.id_empresa into v_empresa_resp
      from public.responsable_empresa r where r.id_responsable = new.id_responsable;
    if v_empresa_resp is distinct from new.id_empresa then
      raise exception 'El responsable % no pertenece a la empresa de la reserva', new.id_responsable
        using errcode = 'check_violation';
    end if;
  end if;

  if new.estado_reserva = 'confirmada'
     and (tg_op = 'INSERT' or old.estado_reserva is distinct from 'confirmada') then
    if not exists (
      select 1 from public.pago pg
       where pg.id_reserva = new.id_reserva and pg.estado = 'aprobado'
    ) then
      raise exception 'La reserva solo se confirma con un pago aprobado (RN-05)'
        using errcode = 'check_violation';
    end if;
  end if;

  -- M-009 (DC-5): no se llega a `en_ejecucion` sin haber registrado la llegada.
  if new.estado_reserva = 'en_ejecucion' and new.hora_llegada_real is null then
    raise exception 'La reserva no pasa a en_ejecucion sin la hora de llegada del personal (DC-5)'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

commit;
