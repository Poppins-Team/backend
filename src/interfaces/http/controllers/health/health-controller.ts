import type { RequestHandler } from 'express';
import type { ConsultarPreparacion, ConsultarSalud } from '../../../../application/health/contract.js';

/** `GET /salud`: el proceso está vivo. Siempre 200 mientras responda. */
export function crearControladorSalud(consultar: ConsultarSalud): RequestHandler {
  return async (_req, res, next) => {
    try {
      res.json(await consultar());
    } catch (error) {
      next(error);
    }
  };
}

/** `GET /salud/listo`: 200 si base de datos y Auth responden; 503 con el detalle por componente si no. */
export function crearControladorPreparacion(consultar: ConsultarPreparacion): RequestHandler {
  return async (_req, res, next) => {
    try {
      const estado = await consultar();
      res.status(estado.estado === 'ok' ? 200 : 503).json(estado);
    } catch (error) {
      next(error);
    }
  };
}
