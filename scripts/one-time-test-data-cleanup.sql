-- =====================================================================
--  Limpieza ÚNICA de los datos de pruebas automáticas en "Database" (DB-010, BE-017, DEC-14; ORDEN-CC-BACKEND-2 B1.4)
--  (nombre en la orden: scripts/limpieza-unica-pruebas.sql)
--
--  QUÉ HACE (todo dentro de una transacción):
--    1. borra la bitácora de los administradores `@pruebas.poppins.invalid`;
--    2. borra esos administradores (solo los que ninguna otra tabla referencia: verificaciones y tickets);
--    3. borra los consentimientos de prueba (`version_politica` = 'prueba-…'), los de los usuarios de Auth de ese dominio y
--       los que quedaron sin `id_auth` con canal `app` (los que dejan las pruebas de la política de privacidad, PB-28);
--    4. borra los usuarios de Auth de ese dominio que ningún perfil usa.
--  NO TOCA: cuentas `@demo.poppins.invalid` ni cuentas reales (el dominio `.invalid` está reservado y no existe en la vida
--  real). Los conteos antes y después se muestran al final: van al PR.
--
--  CÓMO USARLO (solo con la orden expresa de Randy; nadie más lo ejecuta, y solo una vez):
--    1. Respaldo previo. Dashboard → Database → Backups (confirmar que hay uno de hoy) o, con la cadena de conexión del
--       propietario:
--         pg_dump "<cadena>" --data-only -t public.bitacora_auditoria -t public.administrador -t interno.consentimiento > respaldo-pruebas.sql
--    2. Revisar este archivo (Randy).
--    3. Pegarlo COMPLETO en el SQL Editor con el rol propietario (postgres). Para ensayarlo sin cambiar nada, cambie la
--       última línea `commit;` por `rollback;`: los conteos de "despues" se calculan igual dentro de la transacción.
--    4. Guardar el resultado de la consulta final (conteos antes y después) en el PR.
--
--  ATENCIÓN, SOLO VALE ANTES DEL LANZAMIENTO: el borrado de consentimientos con `id_auth` nulo y canal `app` supone que todos
--  son de pruebas. Después del lanzamiento un consentimiento sin `id_auth` puede ser la prueba legal de un usuario real que
--  borró su cuenta (la FK es `on delete set null` justamente para conservarlo): este criterio NO debe volver a usarse.
--  Es una limpieza solo del propietario; nunca va en el script que corre como `poppins_api` (`clean-test-data.ts`).
--
--  `poppins_api` no puede borrar la bitácora ni los consentimientos (solo agregado): por eso esto corre con el propietario,
--  fuera de la API. Ninguna prueba automática vuelve a escribir en "Database" (B1.1).
-- =====================================================================

begin;

create temp table _limpieza_pruebas (concepto text primary key, antes bigint, despues bigint);

-- Conjuntos afectados ----------------------------------------------------------------------------------------------
create temp table _admins_prueba on commit drop as
  select id_administrador from public.administrador where lower(correo) like '%@pruebas.poppins.invalid';

create temp table _auth_prueba on commit drop as
  select id from auth.users where lower(email) like '%@pruebas.poppins.invalid';

-- Conteos antes ----------------------------------------------------------------------------------------------------
insert into _limpieza_pruebas (concepto, antes) values
  ('administradores (todos)',               (select count(*) from public.administrador)),
  ('administradores de pruebas',            (select count(*) from _admins_prueba)),
  ('administradores demo (no se tocan)',    (select count(*) from public.administrador where lower(correo) like '%@demo.poppins.invalid')),
  ('bitácora (todas)',                      (select count(*) from public.bitacora_auditoria)),
  ('bitácora de administradores de pruebas',(select count(*) from public.bitacora_auditoria b join _admins_prueba a using (id_administrador))),
  ('consentimientos (todos)',               (select count(*) from interno.consentimiento)),
  ('consentimientos de pruebas',            (select count(*) from interno.consentimiento
                                              where version_politica like 'prueba-%' or id_auth in (select id from _auth_prueba)
                                                 or (id_auth is null and canal = 'app'))),
  ('usuarios de Auth (todos)',              (select count(*) from auth.users)),
  ('usuarios de Auth de pruebas',           (select count(*) from _auth_prueba));

-- 1. Bitácora de los administradores de pruebas ----------------------------------------------------------------------
delete from public.bitacora_auditoria b
 using _admins_prueba a
 where b.id_administrador = a.id_administrador;

-- 2. Los administradores de pruebas que nada más referencia --------------------------------------------------------------
delete from public.administrador ad
 using _admins_prueba a
 where ad.id_administrador = a.id_administrador
   and not exists (select 1 from public.verificacion_empresa v where v.id_administrador = ad.id_administrador)
   and not exists (select 1 from public.verificacion_personal v where v.id_administrador = ad.id_administrador)
   and not exists (select 1 from public.ticket_soporte t where t.id_administrador = ad.id_administrador)
   and not exists (select 1 from public.mensaje_ticket m where m.id_administrador = ad.id_administrador);

-- 3. Consentimientos de pruebas ---------------------------------------------------------------------------------------
delete from interno.consentimiento
 where version_politica like 'prueba-%' or id_auth in (select id from _auth_prueba)
    or (id_auth is null and canal = 'app'); -- solo antes del lanzamiento (ver la advertencia del encabezado)

-- 4. Usuarios de Auth de pruebas que ningún perfil usa ------------------------------------------------------------------
delete from auth.users u
 using _auth_prueba a
 where u.id = a.id
   and not exists (select 1 from public.usuario p where p.id_auth = u.id)
   and not exists (select 1 from public.responsable_empresa p where p.id_auth = u.id)
   and not exists (select 1 from public.personal p where p.id_auth = u.id)
   and not exists (select 1 from public.administrador p where p.id_auth = u.id);

-- Conteos después -------------------------------------------------------------------------------------------------------
update _limpieza_pruebas set despues = case concepto
  when 'administradores (todos)'                then (select count(*) from public.administrador)
  when 'administradores de pruebas'             then (select count(*) from public.administrador where lower(correo) like '%@pruebas.poppins.invalid')
  when 'administradores demo (no se tocan)'     then (select count(*) from public.administrador where lower(correo) like '%@demo.poppins.invalid')
  when 'bitácora (todas)'                       then (select count(*) from public.bitacora_auditoria)
  when 'bitácora de administradores de pruebas' then (select count(*) from public.bitacora_auditoria b
                                                       join public.administrador a using (id_administrador)
                                                      where lower(a.correo) like '%@pruebas.poppins.invalid')
  when 'consentimientos (todos)'                then (select count(*) from interno.consentimiento)
  when 'consentimientos de pruebas'             then (select count(*) from interno.consentimiento where version_politica like 'prueba-%' or (id_auth is null and canal = 'app'))
  when 'usuarios de Auth (todos)'               then (select count(*) from auth.users)
  when 'usuarios de Auth de pruebas'            then (select count(*) from auth.users where lower(email) like '%@pruebas.poppins.invalid')
end;

-- Seguridad: lo que no es de pruebas no cambió. Si algo cambió, se aborta y no se borra nada.
do $$
declare
  v_demo_antes bigint;
  v_demo_despues bigint;
begin
  select antes, despues into v_demo_antes, v_demo_despues
    from _limpieza_pruebas where concepto = 'administradores demo (no se tocan)';
  if v_demo_antes is distinct from v_demo_despues then
    raise exception 'La limpieza tocó administradores de demostración (% -> %): se aborta', v_demo_antes, v_demo_despues;
  end if;
end $$;

select concepto, antes, despues from _limpieza_pruebas order by concepto;

commit;
