import type { RequestHandler } from 'express';
import type { Logger } from '../../../shared/log.js';
import { setLogger, getCorrelationId } from '../request-context.js';

/**
 * Deja un logger con el `correlationId` en la petición y registra una línea al terminar. Solo registra método,
 * ruta **sin** query string, estado y duración: nunca cabeceras ni cuerpo (RS-22).
 */
export function requestLogging(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    const log = logger.child({ correlationId: getCorrelationId(res) });
    setLogger(res, log);
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      log.info(
        { method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, durationMs: Math.round(durationMs) },
        'request',
      );
    });
    next();
  };
}
