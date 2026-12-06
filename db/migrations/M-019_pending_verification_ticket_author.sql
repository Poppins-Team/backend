-- =====================================================================
--  M-019 · Una sola verificación pendiente y autor obligatorio del ticket (DB-007, DB-017; ORDEN-CC-BACKEND-2 B5.4 y B5.5)
--  (nombre en la orden: M-019_verificacion_pendiente_unica.sql)
--
--  1. Índices únicos parciales: una empresa y un personal solo pueden tener UNA verificación `pendiente` a la vez. El reenvío
--     de documentos reemplaza los de la pendiente (lo hace el backend).
--  2. `ticket_soporte`: `check (num_nonnulls(id_usuario, id_responsable) = 1)`: todo ticket tiene exactamente un autor.
--
--  ANTES comprueba los datos actuales; si ya hay varias pendientes de una misma entidad, o tickets sin autor o con dos, se
--  detiene con el listado y NO cambia nada: consultar a Randy.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-019_pending_verification_ticket_author.reverse.sql
-- =====================================================================

begin;

do $$
declare
  v_lista text;
begin
  select string_agg(id_empresa::text, ', ') into v_lista
    from (select id_empresa from public.verificacion_empresa where estado_verificacion = 'pendiente'
           group by id_empresa having count(*) > 1) d;
  if v_lista is not null then
    raise exception 'M-019: empresas con varias verificaciones pendientes (%). Consulte a Randy antes de continuar.', v_lista;
  end if;

  select string_agg(id_personal::text, ', ') into v_lista
    from (select id_personal from public.verificacion_personal where estado_verificacion = 'pendiente'
           group by id_personal having count(*) > 1) d;
  if v_lista is not null then
    raise exception 'M-019: personal con varias verificaciones pendientes (%). Consulte a Randy antes de continuar.', v_lista;
  end if;

  select string_agg(id_ticket::text, ', ') into v_lista
    from public.ticket_soporte where num_nonnulls(id_usuario, id_responsable) <> 1;
  if v_lista is not null then
    raise exception 'M-019: tickets sin autor o con dos autores (%). Consulte a Randy antes de continuar.', v_lista;
  end if;
end $$;

create unique index if not exists ux_verificacion_empresa_pendiente
  on public.verificacion_empresa (id_empresa) where estado_verificacion = 'pendiente';
create unique index if not exists ux_verificacion_personal_pendiente
  on public.verificacion_personal (id_personal) where estado_verificacion = 'pendiente';

alter table public.ticket_soporte drop constraint if exists ck_ticket_un_autor;
alter table public.ticket_soporte add constraint ck_ticket_un_autor
  check (num_nonnulls(id_usuario, id_responsable) = 1);

insert into interno.version_esquema (codigo) values ('M-019') on conflict (codigo) do nothing;

commit;
