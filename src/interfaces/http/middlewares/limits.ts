import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { LimiteExcedido, NoEncontrado } from '../../../shared/errors.js';

/**
 * Límite global por IP en memoria (D-8: una sola instancia en el piloto). Los límites por ruta (registro,
 * reservas, pagos) se añaden en sus checkpoints.
 */
export function limiteGlobalPorIp(peticionesPorMinuto: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: peticionesPorMinuto,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new LimiteExcedido()),
  });
}

/** Cualquier ruta no registrada → 404 con el formato de error uniforme. */
export function rutaNoEncontrada(): RequestHandler {
  return (_req, _res, next) => next(new NoEncontrado('Ruta no encontrada', 'ruta_no_encontrada'));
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
    handler: (_req, _res, next) => next(new LimiteExcedido()),
  });
}
