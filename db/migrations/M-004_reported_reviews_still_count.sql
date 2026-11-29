-- =====================================================================
--  Una reseña reportada sigue contando
--
--  Propósito: la empresa puede reportar una reseña y que "deja de contar solo si el administrador la oculta".
--
--  Cambio: el promedio y el total cuentan toda reseña que no esté `oculta`
--  (`visible` y `reportada`). Solo cambia la condición del filtro; el resto
--  de la función es idéntico.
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
         and rs.estado_moderacion <> 'oculta'   -- M-004: una reportada sigue contando hasta que se oculte
    ) s
   where e.id_empresa = v_empresa;

  return null;
end;
$$;

revoke all on function public.fn_recalcular_reputacion() from public;

comment on function public.fn_recalcular_reputacion() is
  'Reputación de la empresa: promedio y total de reseñas no ocultas (visible y reportada). M-004, ORDEN-CC-BACKEND-1';

-- Recalcula con la regla nueva las empresas que ya tienen reseñas.
update public.empresa e
   set calificacion_promedio = coalesce(s.promedio, 0),
       total_resenas         = coalesce(s.total, 0)
  from (
    select r.id_empresa, round(avg(rs.calificacion)::numeric, 2) as promedio, count(*)::int as total
      from public.resena rs
      join public.reserva r on r.id_reserva = rs.id_reserva
     where rs.estado_moderacion <> 'oculta'
     group by r.id_empresa
  ) s
 where e.id_empresa = s.id_empresa;

commit;
