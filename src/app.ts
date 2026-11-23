import express, { type Express } from 'express';
import type { CasosDeUso } from './application/use-cases.js';
import type { Logger } from './shared/log.js';
import { correlacion } from './interfaces/http/middlewares/correlation.js';
import { cabecerasSeguridad, corsListaBlanca } from './interfaces/http/middlewares/http-security.js';
import { registroPeticiones } from './interfaces/http/middlewares/request-logging.js';
import { limiteGlobalPorIp, rutaNoEncontrada } from './interfaces/http/middlewares/limits.js';
import { manejadorErrores } from './interfaces/http/middlewares/error-handler.js';
import type { OpcionesHttp } from './interfaces/http/options.js';
import { crearRouterV1 } from './interfaces/http/routes/v1/index.js';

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
  // La firma de la notificación de la pasarela se calcula sobre los bytes exactos: se guarda el cuerpo crudo (CP3.4).
  app.use(express.json({ limit: dep.http.limiteCuerpo ?? '100kb', strict: true, verify: (req, _res, buf) => { (req as { rawBody?: string }).rawBody = buf.toString('utf8'); } }));
  app.use(registroPeticiones(dep.logger));
  app.use(limiteGlobalPorIp(dep.http.limiteGlobalPorMinuto));

  app.use('/api/v1', crearRouterV1(dep.casos));

  app.use(rutaNoEncontrada());
  app.use(manejadorErrores(dep.logger));
  return app;
}
