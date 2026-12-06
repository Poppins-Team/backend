import fs from 'node:fs';
import { createContainer } from './composition/container.js';
import { loadConfig, ConfigError } from './config/config.js';
import { startWorker } from './worker-runner.js';

/**
 * Proceso worker (CP7.2, Arquitectura §6.2): procesa la outbox, cancela las retenciones vencidas cada minuto y
 * limpia la idempotencia vencida. Va aparte de la API: `npm run worker`.
 */
if (process.env.POPPINS_NO_ENV_FILE !== '1' && fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}

let config;
try {
  config = loadConfig(process.env);
} catch (e) {
  if (e instanceof ConfigError) {
    // Solo nombres de variables y problemas, nunca valores.
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}

const container = createContainer(config);
const tasks = container.internal.worker;
const worker = startWorker({
  processOutbox: () => tasks.processOutbox(),
  expireHolds: () => tasks.expireHolds(),
  purgeIdempotency: () => tasks.purgeIdempotency(),
  reviewOverdueBookings: () => tasks.reviewOverdueBookings(),
  notifySlaExpiry: () => tasks.notifySlaExpiry(),
}, { logger: container.logger });
container.logger.info({ environment: config.environment }, 'Poppins worker running');

function shutdown(signal: string): void {
  container.logger.info({ signal }, 'shutting down the worker');
  // Apagado ordenado: termina las vueltas en curso y cierra el pool.
  worker.stop().then(() => container.close()).finally(() => process.exit(0));
  setTimeout(() => process.exit(1), 30_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
