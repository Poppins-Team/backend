-- =====================================================================
--  M-014 · Nombres congelados en la reserva (DB-004, TRANS-014; ORDEN-CC-BACKEND-2 B2.2)
--  (nombre en la orden: M-014_reserva_nombres_congelados.sql)
--
--  La reserva congelaba precios y dirección, pero el nombre de la categoría y de los adicionales se leía del catálogo vivo:
--  renombrar "Limpieza Profunda" cambiaba todo el historial. Se agregan:
--    · reserva.categoria_nombre                       el nombre de la categoría al contratar
--    · reserva_servicio_adicional.nombre_congelado    el nombre del adicional al contratar
--  Se rellenan con el nombre actual y después pasan a NOT NULL. Un disparador BEFORE INSERT los llena si el que inserta no
--  los manda (el backend los manda siempre): ninguna reserva queda sin nombre congelado.
--
--  Nota: el relleno actualiza `fecha_actualizacion` de las reservas existentes (disparador fn_set_fecha_actualizacion).
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-014_booking_frozen_names.reverse.sql
-- =====================================================================

begin;

alter table public.reserva add column if not exists categoria_nombre text;
alter table public.reserva_servicio_adicional add column if not exists nombre_congelado text;

update public.reserva r
   set categoria_nombre = c.nombre
  from public.categoria_servicio c
 where c.id_categoria = r.id_categoria and r.categoria_nombre is null;

update public.reserva_servicio_adicional x
   set nombre_congelado = a.nombre
  from public.servicio_adicional a
 where a.id_servicio_adicional = x.id_servicio_adicional and x.nombre_congelado is null;

alter table public.reserva alter column categoria_nombre set not null;
alter table public.reserva_servicio_adicional alter column nombre_congelado set not null;

create or replace function public.fn_congelar_nombres_reserva()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'reserva' then
    if new.categoria_nombre is null then
      select c.nombre into new.categoria_nombre from public.categoria_servicio c where c.id_categoria = new.id_categoria;
    end if;
  else
    if new.nombre_congelado is null then
      select a.nombre into new.nombre_congelado from public.servicio_adicional a where a.id_servicio_adicional = new.id_servicio_adicional;
    end if;
  end if;
  return new;
end;
$$;

-- Los disparadores BEFORE se ejecutan antes de comprobar NOT NULL: por eso el relleno automático funciona.
drop trigger if exists trg_reserva_congelar_nombres on public.reserva;
create trigger trg_reserva_congelar_nombres
  before insert on public.reserva
  for each row execute function public.fn_congelar_nombres_reserva();

drop trigger if exists trg_reserva_adicional_congelar_nombres on public.reserva_servicio_adicional;
create trigger trg_reserva_adicional_congelar_nombres
  before insert on public.reserva_servicio_adicional
  for each row execute function public.fn_congelar_nombres_reserva();

comment on column public.reserva.categoria_nombre is 'Nombre de la categoría al contratar; no cambia si se renombra la categoría (M-014).';
comment on column public.reserva_servicio_adicional.nombre_congelado is 'Nombre del adicional al contratar; no cambia si se renombra el adicional (M-014).';

insert into interno.version_esquema (codigo) values ('M-014') on conflict (codigo) do nothing;

commit;
