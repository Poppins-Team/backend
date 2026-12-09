-- =====================================================================
--  M-021 · Registros creados por un administrador y motivo en la bitácora (ORDEN-CC-BACKEND-3, G1; BE-003, DEC-13)
--  (nombre en la orden: M-021_creado_por_administrador.sql)
--
--  1. `creado_por_administrador uuid null` con referencia a `public.administrador` en las siete tablas donde el
--     administrador puede crear un registro a nombre de otro: usuario, empresa, responsable_empresa, personal, reserva,
--     ticket_soporte e incidencia. Nulo = lo creó la propia persona (o se creó antes de esta migración).
--  2. `bitacora_auditoria.motivo text null`: toda escritura del administrador de la ORDEN-CC-BACKEND-3 exige un motivo
--     de 5 a 500 caracteres y lo guarda junto a `valor_anterior` y `valor_nuevo`. Las filas anteriores quedan nulas.
--     La bitácora sigue siendo de solo inserción (poppins_api: select, insert).
--
--  Solo agrega columnas nulas: no cambia ni borra datos.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-021_created_by_admin.reverse.sql
-- =====================================================================

begin;

alter table public.usuario             add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);
alter table public.empresa             add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);
alter table public.responsable_empresa add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);
alter table public.personal            add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);
alter table public.reserva             add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);
alter table public.ticket_soporte      add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);
alter table public.incidencia          add column if not exists creado_por_administrador uuid references public.administrador (id_administrador);

comment on column public.usuario.creado_por_administrador is 'Administrador que creó la cuenta a nombre del hogar (BACKEND-3, M-021); nulo si la creó el hogar.';
comment on column public.empresa.creado_por_administrador is 'Administrador que dio de alta la empresa (BACKEND-3, M-021); nulo si se registró sola.';
comment on column public.responsable_empresa.creado_por_administrador is 'Administrador que invitó al responsable (BACKEND-3, M-021).';
comment on column public.personal.creado_por_administrador is 'Administrador que dio de alta al personal (BACKEND-3, M-021).';
comment on column public.reserva.creado_por_administrador is 'Administrador que creó la reserva a nombre del hogar (BACKEND-3, M-021, D-2).';
comment on column public.ticket_soporte.creado_por_administrador is 'Administrador que abrió el ticket a nombre del hogar o de la empresa (BACKEND-3, M-021).';
comment on column public.incidencia.creado_por_administrador is 'Administrador que registró la incidencia a nombre del personal (BACKEND-3, M-021).';

alter table public.bitacora_auditoria add column if not exists motivo text;
alter table public.bitacora_auditoria drop constraint if exists ck_bitacora_motivo;
alter table public.bitacora_auditoria add constraint ck_bitacora_motivo
  check (motivo is null or char_length(motivo) between 5 and 500);

comment on column public.bitacora_auditoria.motivo is
  'Motivo que escribió el administrador (BACKEND-3, M-021): de 5 a 500 caracteres; nulo en las acciones que no lo piden.';

insert into interno.version_esquema (codigo) values ('M-021') on conflict (codigo) do nothing;

commit;
