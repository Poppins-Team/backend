import express, { type Express } from 'express';
import type { UseCases } from './application/use-cases.js';
import type { Logger } from './shared/log.js';
import { correlationId } from './interfaces/http/middlewares/correlation.js';
import { securityHeaders, corsAllowlist } from './interfaces/http/middlewares/http-security.js';
import { requestLogging } from './interfaces/http/middlewares/request-logging.js';
import { globalIpRateLimit, routeNotFound } from './interfaces/http/middlewares/limits.js';
import { workerTickController } from './interfaces/http/controllers/internal/worker-tick-controller.js';
import { errorHandler } from './interfaces/http/middlewares/error-handler.js';
import type { HttpOptions } from './interfaces/http/options.js';
import { createV1Router } from './interfaces/http/routes/v1/index.js';

export interface AppDependencies {
  cases: UseCases;
  http: HttpOptions;
  logger: Logger;
}

/** Crea la app de Express sin escuchar (para pruebas). El orden de los middlewares es el de CP1.2. */
export function createApp(dep: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', dep.http.trustProxy);

  app.use(correlationId());
  app.use(securityHeaders());
  app.use(corsAllowlist(dep.http.originsCors));
  // La firma de la notificación de la pasarela se calcula sobre los bytes exactos: se guarda el cuerpo crudo (CP3.4).
  app.use(express.json({ limit: dep.http.bodyLimit ?? '100kb', strict: true, verify: (req, _res, buf) => { (req as { rawBody?: string }).rawBody = buf.toString('utf8'); } }));
  app.use(requestLogging(dep.logger));
  app.use(globalIpRateLimit(dep.http.globalRateLimitPerMinute));

  // Fuera de /api/v1 y del OpenAPI: no es parte de la API de las apps.
  if (dep.http.workerTick) app.post('/internal/worker/tick', workerTickController(dep.http.workerTick));

  app.use('/api/v1', createV1Router(dep.cases));

  app.use(routeNotFound());
  app.use(errorHandler(dep.logger));
  return app;
}
