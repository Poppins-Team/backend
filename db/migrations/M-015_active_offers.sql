-- =====================================================================
--  M-015 · Ofertas activas o pausadas, descripción de la oferta y solicitud de categoría
--  (DEC-01, DEC-02, DB-002; ORDEN-CC-BACKEND-2 B2.3, B2.5 y B2.6)
--  (nombre en la orden: M-015_ofertas_activas.sql)
--
--  1. `servicio_empresa.activo` y `empresa_servicio_adicional.activo` (true por defecto): la empresa pausa una oferta sin
--     perder su precio. Una oferta pausada no sale en la comparación ni admite reservas nuevas (DEC-02).
--  2. `servicio_empresa.descripcion` (hasta 500 caracteres): qué incluye la oferta, escrito por la empresa (DEC-01).
--  3. Valor `solicitud_categoria` en el enum `tipo_ticket`: la empresa pide una categoría nueva por ticket (DEC-01).
--     PostgreSQL no permite quitar un valor de un enum: la reversa lo deja sin usar.
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-015_active_offers.reverse.sql
-- =====================================================================

begin;

alter table public.servicio_empresa add column if not exists activo boolean not null default true;
alter table public.servicio_empresa add column if not exists descripcion text;
alter table public.empresa_servicio_adicional add column if not exists activo boolean not null default true;

alter table public.servicio_empresa drop constraint if exists ck_servicio_empresa_descripcion;
alter table public.servicio_empresa add constraint ck_servicio_empresa_descripcion
  check (descripcion is null or char_length(descripcion) <= 500);

alter type public.tipo_ticket add value if not exists 'solicitud_categoria';

comment on column public.servicio_empresa.activo is 'false = pausada: conserva precio y duración pero no se ofrece ni se reserva (M-015).';
comment on column public.servicio_empresa.descripcion is 'Qué incluye la oferta, escrito por la empresa; hasta 500 caracteres (M-015).';
comment on column public.empresa_servicio_adicional.activo is 'false = pausado: conserva el precio pero no se ofrece ni se reserva (M-015).';

insert into interno.version_esquema (codigo) values ('M-015') on conflict (codigo) do nothing;

commit;
