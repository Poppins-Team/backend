import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { RateLimitExceeded, NotFound } from '../../../shared/errors.js';

/**
 * Límite global por IP en memoria (D-8: una sola instancia en el piloto). Los límites por ruta (registro,
 * reservas, pagos) se añaden en sus checkpoints.
 */
export function globalIpRateLimit(requestsPerMinute: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: requestsPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new RateLimitExceeded()),
  });
}

/** Cualquier ruta no registrada → 404 con el formato de error uniforme. */
export function routeNotFound(): RequestHandler {
  return (_req, _res, next) => next(new NotFound('Ruta no encontrada', 'route_not_found'));
}

/**
 * Límite por ruta y por IP (RS-12). Cada llamada crea su propio contador, así una app de pruebas nueva empieza en
 * cero. Ejemplo: registro, 10 intentos cada 15 minutos.
 */
export function routeLimitPerIp(maxRequests: number, windowMs: number): RequestHandler {
  return rateLimit({
    windowMs,
    limit: maxRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new RateLimitExceeded()),
  });
}
