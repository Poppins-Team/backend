-- =====================================================================
--  Disparador del worker desde Supabase (docs/vercel-deploy.md)
--
--  Cada 30 segundos, pg_cron llama con pg_net a POST /internal/worker/tick de la API desplegada: procesa la outbox,
--  cancela las retenciones vencidas y limpia la idempotencia. Sustituye a `npm run worker` donde no puede haber un
--  proceso siempre encendido.
--
--  Antes, guardar en Vault la URL completa y el secreto (los valores NO van en este archivo). En el SQL Editor:
--    select vault.create_secret('https://<tu-proyecto>.vercel.app/internal/worker/tick', 'worker_tick_url');
--    select vault.create_secret('<el mismo valor de WORKER_TICK_SECRET>', 'worker_tick_secret');
--
--  Se puede volver a ejecutar: reemplaza la tarea. Para ver las respuestas:
--    select status_code, content, error_msg, created from net._http_response order by created desc limit 10;
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if (select count(*) from vault.decrypted_secrets where name in ('worker_tick_url', 'worker_tick_secret')) < 2 then
    raise exception 'Faltan los secretos worker_tick_url y worker_tick_secret en Vault (ver el encabezado de este archivo)';
  end if;
end $$;

select cron.schedule(
  'poppins-worker-tick',
  '30 seconds',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'worker_tick_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'worker_tick_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
  $job$
);
