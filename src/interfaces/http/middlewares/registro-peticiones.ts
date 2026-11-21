import type { RequestHandler } from 'express';
import type { Logger } from '../../../compartido/log.js';
import { fijarLogger, obtenerCorrelacion } from '../contexto-peticion.js';

/**
 * Deja un logger con el `correlationId` en la petición y registra una línea al terminar. Solo registra método,
 * ruta **sin** query string, estado y duración: nunca cabeceras ni cuerpo (RS-22).
 */
export function registroPeticiones(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const inicio = process.hrtime.bigint();
    const log = logger.hijo({ correlationId: obtenerCorrelacion(res) });
    fijarLogger(res, log);
    res.on('finish', () => {
      const duracionMs = Number(process.hrtime.bigint() - inicio) / 1e6;
      log.info(
        { metodo: req.method, ruta: req.originalUrl.split('?')[0], estado: res.statusCode, duracionMs: Math.round(duracionMs) },
        'petición',
      );
    });
    next();
  };
}
