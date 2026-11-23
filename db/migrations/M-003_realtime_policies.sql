-- =====================================================================
--  M-003 · Políticas de Realtime (ORDEN-CC-BACKEND-1, Anexo C; RS-18, RS-19)
--
--  Propósito: los canales privados `reserva:<id_reserva>` de Supabase
--  Realtime (broadcast) solo los usan las partes de la reserva:
--    · Recibir: el hogar dueño, los responsables activos de la empresa y el
--      personal asignado, mientras la reserva esté confirmada, en_camino o
--      en_ejecucion.
--    · Publicar: solo el personal asignado, solo el evento `posicion` y solo
--      en en_camino o en_ejecucion. La posición viaja del cliente a los
--      suscriptores y nunca pasa por la API ni se guarda (RS-18).
--  Nada más queda permitido: sin otra política, RLS niega el resto.
--
--  Decisión provisional de CC: además de lo que pide el Anexo C, las cuentas
--  suspendidas (hogar o personal) no reciben ni publican. Se revierte
--  quitando las condiciones `estado_cuenta` de la función.
--
--  Requisitos: M-001 aplicada (esquema `interno`).
--  Además, en el panel: Realtime > Settings > activar "solo canales privados"
--  (desactivar el acceso público). Sin eso, un canal público no pasa por RLS.
--
--  Cómo aplicarla: pegar completa en el SQL Editor de Supabase (rol postgres).
--  Es idempotente.
--  Reversa: db/migrations/reverse/M-003_realtime_policies.reverse.sql
-- =====================================================================

begin;

create or replace function interno.puede_usar_canal_reserva(p_topic text, p_publicar boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := auth.uid();
  v_id_reserva   uuid;
  v_estado       public.estado_reserva;
  v_id_usuario   uuid;
  v_id_empresa   uuid;
  v_id_personal  uuid;
begin
  if v_uid is null or p_topic is null or p_publicar is null then
    return false;
  end if;

  -- Solo el formato exacto reserva:<uuid>; cualquier otro tema se niega.
  if p_topic !~* '^reserva:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_id_reserva := substring(p_topic from 9)::uuid;

  select r.estado_reserva, r.id_usuario, r.id_empresa, r.id_personal
    into v_estado, v_id_usuario, v_id_empresa, v_id_personal
    from public.reserva r
   where r.id_reserva = v_id_reserva;

  if not found then
    return false;
  end if;

  -- Publicar: solo el personal asignado, con el servicio en curso.
  if p_publicar then
    if v_estado not in ('en_camino', 'en_ejecucion') or v_id_personal is null then
      return false;
    end if;
    return exists (
      select 1 from public.personal p
       where p.id_personal = v_id_personal
         and p.id_auth = v_uid
         and p.estado_cuenta = 'activa'
    );
  end if;

  -- Recibir.
  if v_estado not in ('confirmada', 'en_camino', 'en_ejecucion') then
    return false;
  end if;

  return exists (
           select 1 from public.usuario u
            where u.id_usuario = v_id_usuario
              and u.id_auth = v_uid
              and u.estado_cuenta = 'activa')
      or exists (
           select 1 from public.responsable_empresa re
            where re.id_empresa = v_id_empresa
              and re.id_auth = v_uid
              and re.estado_cuenta = 'activo')
      or (v_id_personal is not null and exists (
           select 1 from public.personal p
            where p.id_personal = v_id_personal
              and p.id_auth = v_uid
              and p.estado_cuenta = 'activa'));
end;
$$;

comment on function interno.puede_usar_canal_reserva(text, boolean) is
  'M-003 · decide si auth.uid() puede recibir (p_publicar = false) o publicar (true) en reserva:<id> (RS-19)';

-- Solo authenticated la ejecuta (las políticas se evalúan con su rol). USAGE sobre el esquema no da acceso a
-- las tablas de interno: no tienen privilegios para authenticated y tienen RLS sin políticas para ese rol.
revoke all on function interno.puede_usar_canal_reserva(text, boolean) from public, anon;
grant usage on schema interno to authenticated;
grant execute on function interno.puede_usar_canal_reserva(text, boolean) to authenticated;

-- realtime.messages es de supabase_realtime_admin: postgres puede crear políticas sobre ella, pero no alterarla.
-- Supabase la trae con RLS activado; si no lo estuviera, las políticas no servirían de nada y se aborta.
do $$
begin
  if not (select c.relrowsecurity from pg_class c where c.oid = 'realtime.messages'::regclass) then
    raise exception 'realtime.messages no tiene RLS activado: revisar la configuración de Realtime antes de aplicar M-003';
  end if;
end
$$;

drop policy if exists poppins_reserva_recibir on realtime.messages;
create policy poppins_reserva_recibir on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and interno.puede_usar_canal_reserva((select realtime.topic()), false)
  );

drop policy if exists poppins_reserva_publicar on realtime.messages;
create policy poppins_reserva_publicar on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and realtime.messages.event = 'posicion'
    and interno.puede_usar_canal_reserva((select realtime.topic()), true)
  );

commit;
