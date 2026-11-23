-- =====================================================================
--  Reversa de M-002 · Nivel superadmin
--
--  PostgreSQL no permite quitar un valor de un enum ("alter type ... drop
--  value" no existe). El procedimiento es recrear el tipo sin el valor:
--    1. Comprobar que ningún administrador tiene nivel superadmin. Si lo hay,
--       la reversa se detiene: primero hay que eliminar o cambiar de nivel a
--       esos administradores (con su historial en la bitácora, eso exige
--       decidir qué nivel toman; no lo decide este script).
--    2. Renombrar el tipo actual, crear el tipo original de 3 valores,
--       convertir la columna administrador.nivel_permiso y borrar el viejo.
--  Si el tipo ya no tiene superadmin, no hace nada (idempotente).
--  Todo corre en una transacción: si algo falla, no se aplica nada.
-- =====================================================================

begin;

do $$
begin
  if not exists (
    select 1
      from pg_enum e
      join pg_type t on t.oid = e.enumtypid
      join pg_namespace n on n.oid = t.typnamespace
     where n.nspname = 'public' and t.typname = 'nivel_permiso_admin' and e.enumlabel = 'superadmin'
  ) then
    raise notice 'nivel_permiso_admin no tiene superadmin: nada que revertir';
    return;
  end if;

  if exists (select 1 from public.administrador a where a.nivel_permiso::text = 'superadmin') then
    raise exception 'Hay administradores con nivel superadmin: cámbielos o elimínelos antes de revertir M-002';
  end if;

  alter type public.nivel_permiso_admin rename to nivel_permiso_admin_m002;
  create type public.nivel_permiso_admin as enum ('operaciones', 'soporte', 'finanzas');
  alter table public.administrador
    alter column nivel_permiso type public.nivel_permiso_admin
    using nivel_permiso::text::public.nivel_permiso_admin;
  drop type public.nivel_permiso_admin_m002;
end
$$;

commit;
