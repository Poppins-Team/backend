-- =====================================================================
--  Estado de la pasarela de pago simulada
--
--  Propósito: la pasarela simulada guardaba sus cobros en la memoria de cada proceso. Con la API y el worker
--  separados, o con varias instancias (Vercel), un proceso no conocía los cobros de otro: los pagos fallaban con
--  "referencia desconocida" y los reembolsos del worker salían rechazados. Esta tabla técnica (no forma parte de las
--  34 tablas del Diagrama ER) hace de "sistema de la pasarela". Solo se usa con PAYMENTS_SIMULATOR_STORE=database.
--
--  Tabla `interno.pasarela_simulada`:
--    · tipo                 'transaccion' (un cobro) o 'token' (un método guardado)
--    · clave                referencia del cobro o token
--    · datos                transaccion: monto, resultado, fechas y reembolsos; token: últimos 4 dígitos
--    · fecha_actualizacion  último cambio
--
--  Nunca guarda números de tarjeta. Se puede vaciar cuando se quiera: solo se pierde el estado simulado.
-- =====================================================================

begin;

create table if not exists interno.pasarela_simulada (
  tipo                text not null,
  clave               text not null,
  datos               jsonb not null,
  fecha_actualizacion timestamptz not null default now(),
  constraint pk_pasarela_simulada primary key (tipo, clave),
  constraint ck_pasarela_simulada_tipo check (tipo in ('transaccion', 'token')),
  constraint ck_pasarela_simulada_clave check (length(clave) between 1 and 200)
);

revoke all on interno.pasarela_simulada from public, anon, authenticated;
alter table interno.pasarela_simulada enable row level security;
grant select, insert, update, delete on interno.pasarela_simulada to poppins_api;

drop policy if exists api_acceso_pasarela_simulada on interno.pasarela_simulada;
create policy api_acceso_pasarela_simulada on interno.pasarela_simulada
  as permissive for all to poppins_api using (true) with check (true);

commit;
