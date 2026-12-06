-- =====================================================================
--  M-017 · Motivo del reporte de una reseña (DB-016, BE-008; ORDEN-CC-BACKEND-2 B5.1)
--
--  El portal pide el motivo al reportar una reseña y el backend lo descartaba: el administrador moderaba sin saber por qué
--  se reportó. Se agregan `resena.motivo_reporte` (3 a 500 caracteres) y `resena.fecha_reporte`; el autor del reporte es
--  implícito (una empresa solo reporta las reseñas de sus reservas).
--
--  Cómo aplicarla: pegar completa en el SQL Editor (rol postgres), solo con la orden expresa de Randy. Es idempotente.
--  Reversa: db/migrations/reverse/M-017_review_report_reason.reverse.sql
-- =====================================================================

begin;

alter table public.resena add column if not exists motivo_reporte text;
alter table public.resena add column if not exists fecha_reporte timestamptz;

alter table public.resena drop constraint if exists ck_resena_motivo_reporte;
alter table public.resena add constraint ck_resena_motivo_reporte
  check (motivo_reporte is null or char_length(motivo_reporte) between 3 and 500);

comment on column public.resena.motivo_reporte is 'Por qué la empresa reportó la reseña (M-017).';
comment on column public.resena.fecha_reporte is 'Cuándo se reportó la reseña (M-017).';

insert into interno.version_esquema (codigo) values ('M-017') on conflict (codigo) do nothing;

commit;
