import express, { type Express } from 'express';
import type { CasosDeUso } from './aplicacion/casos-de-uso.js';
import type { Logger } from './compartido/log.js';
import { correlacion } from './interfaces/http/middlewares/correlacion.js';
import { cabecerasSeguridad, corsListaBlanca } from './interfaces/http/middlewares/seguridad-http.js';
import { registroPeticiones } from './interfaces/http/middlewares/registro-peticiones.js';
import { limiteGlobalPorIp, rutaNoEncontrada } from './interfaces/http/middlewares/limites.js';
import { manejadorErrores } from './interfaces/http/middlewares/manejador-errores.js';
import type { OpcionesHttp } from './interfaces/http/opciones.js';
import { crearRouterV1 } from './interfaces/http/rutas/v1/index.js';

export interface DependenciasApp {
  casos: CasosDeUso;
  http: OpcionesHttp;
  logger: Logger;
}

/** Crea la app de Express sin escuchar (para pruebas). El orden de los middlewares es el de CP1.2. */
export function crearApp(dep: DependenciasApp): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', dep.http.confiarEnProxy);

  app.use(correlacion());
  app.use(cabecerasSeguridad());
  app.use(corsListaBlanca(dep.http.corsOrigenes));
  app.use(express.json({ limit: dep.http.limiteCuerpo ?? '100kb', strict: true }));
  app.use(registroPeticiones(dep.logger));
  app.use(limiteGlobalPorIp(dep.http.limiteGlobalPorMinuto));

  app.use('/api/v1', crearRouterV1(dep.casos));

  app.use(rutaNoEncontrada());
  app.use(manejadorErrores(dep.logger));
  return app;
}
