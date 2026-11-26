import fs from 'node:fs';
import { crearContenedor } from './composition/container.js';
import { cargarConfiguracion, ErrorConfiguracion } from './config/config.js';
import { startWorker } from './worker-runner.js';

/**
 * Proceso worker (CP7.2, Arquitectura §6.2): procesa la outbox, cancela las retenciones vencidas cada minuto y
 * limpia la idempotencia vencida. Va aparte de la API: `npm run worker`.
 */
if (process.env.POPPINS_SIN_ARCHIVO_ENV !== '1' && fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}

let config;
try {
  config = cargarConfiguracion(process.env);
} catch (e) {
  if (e instanceof ErrorConfiguracion) {
    // Solo nombres de variables y problemas, nunca valores.
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}

const contenedor = crearContenedor(config);
const tareas = contenedor.interno.worker;
const worker = startWorker({
  processOutbox: () => tareas.processOutbox(),
  expireHolds: () => tareas.expireHolds(),
  purgeIdempotency: () => tareas.purgeIdempotency(),
}, { logger: contenedor.logger });
contenedor.logger.info({ entorno: config.entorno }, 'worker Poppins en marcha');

function apagar(senal: string): void {
  contenedor.logger.info({ senal }, 'apagando el worker');
  // Apagado ordenado: termina las vueltas en curso y cierra el pool.
  worker.stop().then(() => contenedor.cerrar()).finally(() => process.exit(0));
  setTimeout(() => process.exit(1), 30_000).unref();
}
process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
