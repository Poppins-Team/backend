import type { ErrorRequestHandler, Request } from 'express';
import {
  PayloadTooLarge,
  InternalError,
  ValidationError,
  isAppError,
  type AppError,
} from '../../../shared/errors.js';
import type { Logger } from '../../../shared/log.js';
import { getCorrelationId, getLogger } from '../request-context.js';

/** Forma uniforme de toda respuesta de error (Q6). */
export interface ErrorBody {
  error: { codigo: string; mensaje: string; referencia: string; detalles?: unknown };
}

/** Errores que lanza el parser de cuerpo de Express (body-parser): traen `type` y `status`. */
function isBodyParseError(e: unknown): e is { type: string; status: number } {
  return typeof e === 'object' && e !== null && typeof (e as { type?: unknown }).type === 'string'
    && typeof (e as { status?: unknown }).status === 'number';
}

function normalize(e: unknown): AppError {
  if (isAppError(e)) return e;
  if (isBodyParseError(e)) {
    if (e.type === 'entity.too.large') return new PayloadTooLarge();
    if (e.type === 'entity.parse.failed') return new ValidationError('El cuerpo no es JSON válido', undefined, 'invalid_json');
    return new ValidationError('El cuerpo de la petición no se pudo leer', undefined, 'invalid_body');
  }
  return new InternalError();
}

const AUDIT_STATUSES = new Set([401, 403, 429]);

/**
 * Traduce cualquier error a `{ error: { codigo, mensaje, referencia } }`. Nunca devuelve trazas, textos de
 * PostgreSQL ni mensajes de errores no controlados (RS-22): esos solo van al log, con la misma referencia.
 */
export function errorHandler(loggerBase: Logger): ErrorRequestHandler {
  return (err: unknown, req: Request, res, _next) => {
    const reference = getCorrelationId(res);
    const log = res.locals.logger ? getLogger(res) : loggerBase.child({ correlationId: reference });
    const e = normalize(err);
    const context = { method: req.method, path: req.originalUrl.split('?')[0], status: e.httpStatus, code: e.code };

    if (e.httpStatus >= 500) {
      log.error({ ...context, err }, 'unhandled error');
    } else if (AUDIT_STATUSES.has(e.httpStatus)) {
      // D-24: los rechazos de acceso de no administradores van al log estructurado de auditoría.
      log.warn({ ...context, type: 'audit', ip: req.ip }, 'access denied');
    } else {
      log.info(context, 'request rejected');
    }

    if (res.headersSent) {
      res.end();
      return;
    }
    const body: ErrorBody = {
      error: {
        codigo: e.code,
        mensaje: e.message,
        referencia: reference,
        ...(e.httpStatus < 500 && e.details !== undefined ? { detalles: e.details } : {}),
      },
    };
    res.status(e.httpStatus).json(body);
  };
}
