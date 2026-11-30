-- =====================================================================
--  Reversa de M-009: la llegada y el inicio vuelven a ser un solo paso.
--  Quita el CHECK, devuelve `fn_validar_reserva` a su texto del Diagrama ER v2.1 y borra `hora_llegada_real`.
--  Se pierde la hora de llegada de las reservas que ya la tuvieran distinta del inicio.
-- =====================================================================

begin;

alter table public.reserva drop constraint if exists ck_reserva_llegada_inicio;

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

  return new;
end;
$$;

alter table public.reserva drop column if exists hora_llegada_real;

commit;
