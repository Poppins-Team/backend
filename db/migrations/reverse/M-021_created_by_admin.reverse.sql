-- =====================================================================
--  Reversa de M-021: quita `creado_por_administrador` de las siete tablas y `motivo` de la bitácora.
--  Se pierde quién creó cada registro a nombre de otro y el motivo de las acciones: exportarlos antes si hacen falta.
-- =====================================================================

begin;

alter table public.bitacora_auditoria drop constraint if exists ck_bitacora_motivo;
alter table public.bitacora_auditoria drop column if exists motivo;

alter table public.incidencia          drop column if exists creado_por_administrador;
alter table public.ticket_soporte      drop column if exists creado_por_administrador;
alter table public.reserva             drop column if exists creado_por_administrador;
alter table public.personal            drop column if exists creado_por_administrador;
alter table public.responsable_empresa drop column if exists creado_por_administrador;
alter table public.empresa             drop column if exists creado_por_administrador;
alter table public.usuario             drop column if exists creado_por_administrador;

delete from interno.version_esquema where codigo = 'M-021';

commit;
