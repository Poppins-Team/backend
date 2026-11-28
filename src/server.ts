import fs from 'node:fs';
import { createApp } from './app.js';
import { createContainer } from './composition/container.js';
import { loadConfig, ConfigError } from './config/config.js';

const start = process.hrtime.bigint();

// Lee `.env` si existe. Las variables ya definidas en el entorno tienen prioridad.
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
const app = createApp(container);

const server = app.listen(config.port, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  const startupMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
  container.logger.info({ port, startupMs, environment: config.environment }, 'Poppins API listening');
});

function shutdown(signal: string): void {
  container.logger.info({ signal }, 'shutting down the API');
  server.close(() => {
    container.close().finally(() => process.exit(0));
  });
  // Si alguna conexión no se cierra a tiempo, se fuerza la salida.
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
