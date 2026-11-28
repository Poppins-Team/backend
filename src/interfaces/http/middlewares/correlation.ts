import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { setCorrelationId } from '../request-context.js';

export const CORRELATION_HEADER = 'X-Correlation-Id';
const VALID_FORMAT = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Usa el `X-Correlation-Id` del cliente si tiene un formato seguro; si no, genera uno nuevo. Se devuelve siempre
 * en la respuesta y sirve de `referencia` en los errores.
 */
export function correlationId(): RequestHandler {
  return (req, res, next) => {
    const received = req.get(CORRELATION_HEADER);
    const id = received && VALID_FORMAT.test(received) ? received : randomUUID();
    setCorrelationId(res, id);
    res.setHeader(CORRELATION_HEADER, id);
    next();
  };
}
