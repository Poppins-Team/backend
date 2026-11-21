import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { fijarCorrelacion } from '../contexto-peticion.js';

export const CABECERA_CORRELACION = 'X-Correlation-Id';
const FORMATO_VALIDO = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Usa el `X-Correlation-Id` del cliente si tiene un formato seguro; si no, genera uno nuevo. Se devuelve siempre
 * en la respuesta y sirve de `referencia` en los errores.
 */
export function correlacion(): RequestHandler {
  return (req, res, next) => {
    const recibido = req.get(CABECERA_CORRELACION);
    const id = recibido && FORMATO_VALIDO.test(recibido) ? recibido : randomUUID();
    fijarCorrelacion(res, id);
    res.setHeader(CABECERA_CORRELACION, id);
    next();
  };
}
