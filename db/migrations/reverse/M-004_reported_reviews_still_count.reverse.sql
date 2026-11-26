-- =====================================================================
--  Reversa de M-004: el trigger vuelve a contar solo las reseñas `visible`
--  (texto original del Diagrama ER v2.1) y se recalcula la reputación.
-- =====================================================================

begin;

create or replace function public.fn_recalcular_reputacion()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reserva  uuid;
  v_empresa  uuid;
begin
  v_reserva := coalesce(new.id_reserva, old.id_reserva);
  select r.id_empresa into v_empresa from public.reserva r where r.id_reserva = v_reserva;

  update public.empresa e
     set calificacion_promedio = coalesce(s.promedio, 0),
         total_resenas         = coalesce(s.total, 0)
    from (
      select round(avg(rs.calificacion)::numeric, 2) as promedio, count(*)::int as total
        from public.resena rs
        join public.reserva r on r.id_reserva = rs.id_reserva
       where r.id_empresa = v_empresa
         and rs.estado_moderacion = 'visible'
    ) s
   where e.id_empresa = v_empresa;

  return null;
end;
$$;

revoke all on function public.fn_recalcular_reputacion() from public;
comment on function public.fn_recalcular_reputacion() is null;

update public.empresa e
   set calificacion_promedio = coalesce(s.promedio, 0),
       total_resenas         = coalesce(s.total, 0)
  from (
    select e2.id_empresa,
           (select round(avg(rs.calificacion)::numeric, 2) from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
             where r.id_empresa = e2.id_empresa and rs.estado_moderacion = 'visible') as promedio,
           (select count(*)::int from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
             where r.id_empresa = e2.id_empresa and rs.estado_moderacion = 'visible') as total
      from public.empresa e2
  ) s
 where e.id_empresa = s.id_empresa;

commit;
