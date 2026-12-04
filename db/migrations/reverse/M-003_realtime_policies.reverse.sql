-- =====================================================================
--  Reversa de M-003 · Políticas de Realtime
--
--  Efecto: sin estas políticas, RLS de realtime.messages niega todo a
--  authenticated: los canales privados reserva:<id> dejan de funcionar para
--  las apps (el broadcast del backend con service_role no cambia).
--  Aplicar ANTES que la reversa de M-001. Es idempotente.
-- =====================================================================

begin;

drop policy if exists poppins_reserva_publicar on realtime.messages;
drop policy if exists poppins_reserva_recibir  on realtime.messages;

drop function if exists interno.puede_usar_canal_reserva(text, boolean);

-- El esquema puede no existir si M-001 ya se revirtió.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'interno') then
    execute 'revoke usage on schema interno from authenticated';
  end if;
end
$$;

commit;
