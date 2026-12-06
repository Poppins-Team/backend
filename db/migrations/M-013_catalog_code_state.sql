-- =====================================================================
--  M-013 · Código, estado y orden de las categorías; unicidad normalizada (DB-001, DB-003; ORDEN-CC-BACKEND-2 B2.1)
--  (nombre en la orden: M-013_catalogo_codigo_estado.sql)
--
--  Los clientes reconocían cada categoría por su nombre: crear o renombrar una la rompía (TRANS-002). Esta migración separa la
--  identidad de la categoría de su texto visible y permite retirarla sin borrarla:
--
--  1. `categoria_servicio.codigo`  texto inmutable en minúsculas ('profunda', 'express', 'mudanza'): `^[a-z0-9_]{2,40}$`,
--     único y no nulo. Un disparador impide cambiarlo.
--  2. `categoria_servicio.activa`   true por defecto; una categoría inactiva no sale en el catálogo ni en la comparación y no
--     admite reservas nuevas (las existentes no cambian).
--  3. `categoria_servicio.orden`   orden de presentación (Profunda 1, Express 2, Mudanza 3; las demás 0).
--  4. Índices únicos sobre la forma normalizada `lower(btrim(nombre))` en `categoria_servicio` y `servicio_adicional`, y
--     `(id_empresa, lower(btrim(zona)), lower(btrim(provincia)))` en `zona_empresa`.
--
--  ANTES de crear los índices comprueba que los datos actuales no los violan; si hay duplicados, se detiene con el listado
--  y NO cambia nada (la migración es una sola transacción): consultar a Randy.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-013_catalog_code_state.reverse.sql
-- =====================================================================

begin;

alter table public.categoria_servicio add column if not exists codigo text;
alter table public.categoria_servicio add column if not exists activa boolean not null default true;
alter table public.categoria_servicio add column if not exists orden smallint not null default 0;

-- Relleno: por coincidencia del nombre actual; cualquier otra categoría recibe un código derivado de su nombre.
update public.categoria_servicio
   set codigo = case
         when lower(nombre) like '%profunda%' then 'profunda'
         when lower(nombre) like '%express%'  then 'express'
         when lower(nombre) like '%mudanza%'  then 'mudanza'
         else left(coalesce(nullif(btrim(regexp_replace(translate(lower(nombre), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', '_', 'g'), '_'), ''), 'cat'), 31)
              || '_' || substr(id_categoria::text, 1, 8)
       end
 where codigo is null;

update public.categoria_servicio
   set orden = case codigo when 'profunda' then 1 when 'express' then 2 when 'mudanza' then 3 else orden end
 where orden = 0;

-- Comprobación previa de duplicados: si los hay, se detiene (y se deshace todo).
do $$
declare
  v_lista text;
begin
  select string_agg(codigo, ', ') into v_lista
    from (select codigo from public.categoria_servicio group by codigo having count(*) > 1) d;
  if v_lista is not null then
    raise exception 'M-013: hay categorías con el mismo código (%). Consulte a Randy antes de continuar.', v_lista;
  end if;

  select string_agg(n, ', ') into v_lista
    from (select lower(btrim(nombre)) as n from public.categoria_servicio group by 1 having count(*) > 1) d;
  if v_lista is not null then
    raise exception 'M-013: hay categorías cuyo nombre normalizado se repite (%). Consulte a Randy antes de continuar.', v_lista;
  end if;

  select string_agg(n, ', ') into v_lista
    from (select lower(btrim(nombre)) as n from public.servicio_adicional group by 1 having count(*) > 1) d;
  if v_lista is not null then
    raise exception 'M-013: hay servicios adicionales cuyo nombre normalizado se repite (%). Consulte a Randy antes de continuar.', v_lista;
  end if;

  select string_agg(id_empresa::text || ':' || z || '/' || p, ', ') into v_lista
    from (select id_empresa, lower(btrim(zona)) as z, lower(btrim(provincia)) as p from public.zona_empresa
           group by 1, 2, 3 having count(*) > 1) d;
  if v_lista is not null then
    raise exception 'M-013: hay zonas repetidas dentro de una empresa (%). Consulte a Randy antes de continuar.', v_lista;
  end if;
end $$;

alter table public.categoria_servicio alter column codigo set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'uq_categoria_codigo') then
    alter table public.categoria_servicio add constraint uq_categoria_codigo unique (codigo);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ck_categoria_codigo') then
    alter table public.categoria_servicio add constraint ck_categoria_codigo check (codigo ~ '^[a-z0-9_]{2,40}$');
  end if;
end $$;

create unique index if not exists ux_categoria_nombre_normalizado on public.categoria_servicio (lower(btrim(nombre)));
create unique index if not exists ux_servicio_adicional_nombre_normalizado on public.servicio_adicional (lower(btrim(nombre)));
create unique index if not exists ux_zona_empresa_normalizada on public.zona_empresa (id_empresa, lower(btrim(zona)), lower(btrim(provincia)));

-- El código es la identidad estable de la categoría: no se cambia nunca.
create or replace function public.fn_categoria_codigo_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.codigo is distinct from old.codigo then
    raise exception 'El código de una categoría no se puede cambiar'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_categoria_codigo_inmutable on public.categoria_servicio;
create trigger trg_categoria_codigo_inmutable
  before update of codigo on public.categoria_servicio
  for each row execute function public.fn_categoria_codigo_inmutable();

comment on column public.categoria_servicio.codigo is 'Identificador estable e inmutable para los clientes (M-013): minúsculas, dígitos y guion bajo.';
comment on column public.categoria_servicio.activa is 'false = retirada: no sale en el catálogo ni la comparación y no admite reservas nuevas (M-013).';
comment on column public.categoria_servicio.orden is 'Orden de presentación en el catálogo (M-013).';

insert into interno.version_esquema (codigo) values ('M-013') on conflict (codigo) do nothing;

commit;
