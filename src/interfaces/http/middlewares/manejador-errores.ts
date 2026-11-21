import type { ErrorRequestHandler, Request } from 'express';
import {
  CargaDemasiadoGrande,
  ErrorInterno,
  ErrorValidacion,
  esErrorAplicacion,
  type ErrorAplicacion,
} from '../../../compartido/errores.js';
import type { Logger } from '../../../compartido/log.js';
import { obtenerCorrelacion, obtenerLogger } from '../contexto-peticion.js';

/** Forma uniforme de toda respuesta de error (Q6). */
export interface CuerpoError {
  error: { codigo: string; mensaje: string; referencia: string; detalles?: unknown };
}

/** Errores que lanza el parser de cuerpo de Express (body-parser): traen `type` y `status`. */
function esErrorDeCuerpo(e: unknown): e is { type: string; status: number } {
  return typeof e === 'object' && e !== null && typeof (e as { type?: unknown }).type === 'string'
    && typeof (e as { status?: unknown }).status === 'number';
}

function normalizar(e: unknown): ErrorAplicacion {
  if (esErrorAplicacion(e)) return e;
  if (esErrorDeCuerpo(e)) {
    if (e.type === 'entity.too.large') return new CargaDemasiadoGrande();
    if (e.type === 'entity.parse.failed') return new ErrorValidacion('El cuerpo no es JSON válido', undefined, 'json_invalido');
    return new ErrorValidacion('El cuerpo de la petición no se pudo leer', undefined, 'cuerpo_invalido');
  }
  return new ErrorInterno();
}

const ESTADOS_AUDITORIA = new Set([401, 403, 429]);

/**
 * Traduce cualquier error a `{ error: { codigo, mensaje, referencia } }`. Nunca devuelve trazas, textos de
 * PostgreSQL ni mensajes de errores no controlados (RS-22): esos solo van al log, con la misma referencia.
 */
export function manejadorErrores(loggerBase: Logger): ErrorRequestHandler {
  return (err: unknown, req: Request, res, _next) => {
    const referencia = obtenerCorrelacion(res);
    const log = res.locals.logger ? obtenerLogger(res) : loggerBase.hijo({ correlationId: referencia });
    const e = normalizar(err);
    const contexto = { metodo: req.method, ruta: req.originalUrl.split('?')[0], estado: e.estadoHttp, codigo: e.codigo };

    if (e.estadoHttp >= 500) {
      log.error({ ...contexto, err }, 'error no controlado');
    } else if (ESTADOS_AUDITORIA.has(e.estadoHttp)) {
      // D-24: los rechazos de acceso de no administradores van al log estructurado de auditoría.
      log.warn({ ...contexto, tipo: 'auditoria', ip: req.ip }, 'acceso rechazado');
    } else {
      log.info(contexto, 'petición rechazada');
    }

    if (res.headersSent) {
      res.end();
      return;
    }
    const cuerpo: CuerpoError = {
      error: {
        codigo: e.codigo,
        mensaje: e.message,
        referencia,
        ...(e.estadoHttp < 500 && e.detalles !== undefined ? { detalles: e.detalles } : {}),
      },
    };
    res.status(e.estadoHttp).json(cuerpo);
  };
}
