-- Quita el disparador del worker. No borra las extensiones ni los secretos de Vault.
select cron.unschedule(jobid) from cron.job where jobname = 'poppins-worker-tick';
