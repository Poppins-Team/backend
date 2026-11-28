import type { RequestHandler } from 'express';
import type { ReadinessQuery, HealthQuery } from '../../../../application/health/contract.js';

/** `GET /salud`: el proceso está vivo. Siempre 200 mientras responda. */
export function createHealthController(query: HealthQuery): RequestHandler {
  return async (_req, res, next) => {
    try {
      res.json(await query());
    } catch (error) {
      next(error);
    }
  };
}

/** `GET /salud/listo`: 200 si base de datos y Auth responden; 503 con el detalle por componente si no. */
export function createReadinessController(query: ReadinessQuery): RequestHandler {
  return async (_req, res, next) => {
    try {
      const status = await query();
      res.status(status.estado === 'ok' ? 200 : 503).json(status);
    } catch (error) {
      next(error);
    }
  };
}
