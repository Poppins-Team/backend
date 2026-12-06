-- =====================================================================
--  Refresco de la demostración (DB-011, ORDEN-CC-BACKEND-2 B1.5)
--  (nombre en la orden: db/seeds/002_demo_refresh.sql; el 002 ya lo usa la carga de datos de demostración)
--
--  Los datos de demostración envejecen: los cupos terminan unos 14 días después de cargarlos y las reservas
--  "en camino" y "en ejecución" se quedan así para siempre. Este script es IDEMPOTENTE: se puede ejecutar cuantas veces se
--  quiera y solo cambia lo que hace falta.
--
--  SOLO TOCA filas de demostración: empresas con correo `@demo.poppins.invalid` y reservas de hogares con correo
--  `@demo.poppins.invalid`. Cuentas reales y datos reales no cambian. Se aplica en "Database" solo con la orden de Randy.
--
--  Qué hace:
--    1. Cupos. Para cada empresa de demostración certificada, completa los cupos de los próximos 21 días con el mismo
--       patrón de días y horas de la carga original (08:00-13:00 y 13:00-18:00, hora de República Dominicana) y la
--       capacidad que ya tenía esa empresa. No toca los cupos que ya existen ni los que tienen reservas.
--    2. Reservas "en ejecución" con más de 12 h de la hora del servicio: pasan a `completada`, con `hora_fin_real` (la
--       hora de inicio real, o la del servicio, más 2 h) y los hitos `fin_limpieza` y `completada` del seguimiento. Son el
--       escenario "servicio terminado" de la demostración.
--    3. Reservas "en camino" con más de 12 h de la hora del servicio: vuelven a una fecha futura (dentro de 35 minutos), con
--       su hito `en_camino` ahora. Son el escenario "el personal va en camino" de la demostración.
--
--  Cómo aplicarlo: pegar completo en el SQL Editor (rol postgres).
-- =====================================================================

begin;

-- 1. Cupos ---------------------------------------------------------------------------------------------------------------
insert into public.cupo (id_empresa, fecha_hora_inicio, fecha_hora_fin, capacidad)
select e.id_empresa,
       ((current_date + d.d) + s.inicio) at time zone 'America/Santo_Domingo',
       ((current_date + d.d) + s.fin) at time zone 'America/Santo_Domingo',
       coalesce((select c.capacidad from public.cupo c where c.id_empresa = e.id_empresa
                  order by c.fecha_hora_inicio desc limit 1), 2)
  from public.empresa e
  cross join generate_series(0, 21) as d(d)
  cross join (values (time '08:00', time '13:00'), (time '13:00', time '18:00')) as s(inicio, fin)
 where e.correo_empresarial like '%@demo.poppins.invalid'
   and e.estado_operativo = 'certificada'
   and not exists (
     select 1 from public.cupo x
      where x.id_empresa = e.id_empresa
        and x.fecha_hora_inicio = ((current_date + d.d) + s.inicio) at time zone 'America/Santo_Domingo')
on conflict do nothing;

-- Reservas de demostración (los hogares de demostración) ------------------------------------------------------------------
create temp table _demo_reservas on commit drop as
  select r.id_reserva, r.estado_reserva, r.fecha_hora, r.hora_inicio_real, r.id_personal
    from public.reserva r
    join public.usuario u on u.id_usuario = r.id_usuario
   where u.correo like '%@demo.poppins.invalid'
     and r.estado_reserva in ('en_camino', 'en_ejecucion')
     and r.fecha_hora < now() - interval '12 hours';

-- 2. En ejecución → completada ----------------------------------------------------------------------------------------------
update public.reserva r
   set estado_reserva = 'completada',
       hora_fin_real = coalesce(r.hora_inicio_real, r.fecha_hora) + interval '2 hours',
       hora_inicio_real = coalesce(r.hora_inicio_real, r.fecha_hora)
  from _demo_reservas d
 where r.id_reserva = d.id_reserva and d.estado_reserva = 'en_ejecucion';

insert into public.seguimiento (id_reserva, id_personal, evento_seguimiento, fecha_evento)
select d.id_reserva, d.id_personal, e.ev::public.evento_seguimiento,
       coalesce(d.hora_inicio_real, d.fecha_hora) + e.mas
  from _demo_reservas d
  cross join (values ('fin_limpieza', interval '2 hours'), ('completada', interval '2 hours 2 minutes')) as e(ev, mas)
 where d.estado_reserva = 'en_ejecucion' and d.id_personal is not null
   and not exists (select 1 from public.seguimiento s
                    where s.id_reserva = d.id_reserva and s.evento_seguimiento = e.ev::public.evento_seguimiento);

-- 3. En camino → fecha futura ------------------------------------------------------------------------------------------------
update public.reserva r
   set fecha_hora = now() + interval '35 minutes'
  from _demo_reservas d
 where r.id_reserva = d.id_reserva and d.estado_reserva = 'en_camino';

update public.seguimiento s
   set fecha_evento = now()
  from _demo_reservas d
 where s.id_reserva = d.id_reserva and d.estado_reserva = 'en_camino' and s.evento_seguimiento = 'en_camino';

commit;
