import type { RequestHandler } from 'express';
import type { ConsultarSalud } from '../../../../aplicacion/salud/contrato.js';

export function crearControladorSalud(consultar: ConsultarSalud): RequestHandler {
  return async (req, res, next) => {
    try {
      const estado = await consultar();
      res.json(estado);
    } catch (error) {
      next(error);
    }
  };
}