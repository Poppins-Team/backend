-- =====================================================================
--  Parámetros generales
--
--  Propósito: los parámetros de negocio solo se cambiaban en el `.env`. Esta tabla técnica los guarda para que el
--  superadmin los edite desde el backoffice, con bitácora. Los valores del `.env` son solo la semilla inicial: la API
--  llena las claves que falten al arrancar y después manda lo guardado aquí.
--
--  Tabla `interno.parametro` (no forma parte de las 34 tablas del Diagrama ER):
--    · clave                 una de las 8 claves de abajo
--    · valor                 numeric(6,2); nulo solo en los SLA (sin SLA)
--    · descripcion           texto para el backoffice
--    · fecha_actualizacion   cuándo se cambió por última vez
--    · id_administrador      quién lo cambió por última vez (nulo si fue la semilla)
--
--  Claves: comision_por_defecto, itbis, penalidad_confirmada, penalidad_en_camino (porcentajes de 0 a 100),
--  tolerancia_puntualidad_minutos (0 a 1440) y sla_horas_alta, sla_horas_media, sla_horas_baja (horas mayores que 0, o
--  nulo).
-- =====================================================================

begin;

create table if not exists interno.parametro (
  clave               text primary key,
  valor               numeric(6,2),
  descripcion         text not null default '',
  fecha_actualizacion timestamptz not null default now(),
  id_administrador    uuid references public.administrador (id_administrador) on delete set null,
  constraint ck_parametro_clave check (clave in (
    'comision_por_defecto', 'itbis', 'penalidad_confirmada', 'penalidad_en_camino',
    'tolerancia_puntualidad_minutos', 'sla_horas_alta', 'sla_horas_media', 'sla_horas_baja'
  )),
  constraint ck_parametro_valor check (
    case
      when clave in ('comision_por_defecto', 'itbis', 'penalidad_confirmada', 'penalidad_en_camino')
        then valor is not null and valor between 0 and 100
      when clave = 'tolerancia_puntualidad_minutos'
        then valor is not null and valor between 0 and 1440
      else valor is null or valor > 0
    end
  )
);

revoke all on interno.parametro from public, anon, authenticated;
alter table interno.parametro enable row level security;
grant select, insert, update on interno.parametro to poppins_api;

drop policy if exists api_acceso_parametro on interno.parametro;
create policy api_acceso_parametro on interno.parametro
  as permissive for all to poppins_api using (true) with check (true);

commit;
