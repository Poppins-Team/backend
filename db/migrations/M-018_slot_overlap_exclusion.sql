-- =====================================================================
--  M-018 · Exclusión de cupos solapados (DB-006, BE-012; ORDEN-CC-BACKEND-2 B5.3)
--
--  Una empresa no puede tener dos cupos que se solapan: `exclude using gist (id_empresa with =, tstzrange(inicio, fin) with &&)`.
--  El rango es semiabierto: un cupo que termina a las 13:00 y otro que empieza a las 13:00 no se solapan. Requiere la
--  extensión `btree_gist` (en el esquema `extensions` de Supabase).
--
--  ANTES comprueba que los cupos actuales no se solapan; si hay solapes, se detiene con el listado y NO cambia nada: consultar
--  a Randy (la orden pide medirlo antes de aplicar). La API traduce la violación a 409 `slot_overlap`.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-018_slot_overlap_exclusion.reverse.sql
-- =====================================================================

begin;

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

do $$
declare
  v_lista text;
begin
  select string_agg(a.id_cupo::text || ' x ' || b.id_cupo::text, ', ') into v_lista
    from public.cupo a
    join public.cupo b on b.id_empresa = a.id_empresa and a.id_cupo < b.id_cupo
                      and tstzrange(a.fecha_hora_inicio, a.fecha_hora_fin) && tstzrange(b.fecha_hora_inicio, b.fecha_hora_fin);
  if v_lista is not null then
    raise exception 'M-018: hay cupos solapados dentro de una empresa (%). Consulte a Randy antes de continuar.', v_lista;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ex_cupo_sin_solape') then
    alter table public.cupo add constraint ex_cupo_sin_solape
      exclude using gist (id_empresa with =, tstzrange(fecha_hora_inicio, fecha_hora_fin) with &&);
  end if;
end $$;

insert into interno.version_esquema (codigo) values ('M-018') on conflict (codigo) do nothing;

commit;
