import fs from 'node:fs';
import { crearApp } from './app.js';
import { crearContenedor } from './composicion/contenedor.js';
import { cargarConfiguracion, ErrorConfiguracion } from './configuracion/configuracion.js';

const inicio = process.hrtime.bigint();

// Lee `.env` si existe. Las variables ya definidas en el entorno tienen prioridad.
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
const app = crearApp(contenedor);

const servidor = app.listen(config.puerto, () => {
  const direccion = servidor.address();
  const puerto = typeof direccion === 'object' && direccion ? direccion.port : config.puerto;
  const arranqueMs = Math.round(Number(process.hrtime.bigint() - inicio) / 1e6);
  contenedor.logger.info({ puerto, arranqueMs, entorno: config.entorno }, 'API Poppins escuchando');
});

function apagar(senal: string): void {
  contenedor.logger.info({ senal }, 'apagando la API');
  servidor.close(() => {
    contenedor.cerrar().finally(() => process.exit(0));
  });
  // Si alguna conexión no se cierra a tiempo, se fuerza la salida.
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
