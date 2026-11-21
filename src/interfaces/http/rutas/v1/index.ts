import { Router } from 'express';
import type { CasosDeUso } from '../../../../aplicacion/casos-de-uso.js';
import { crearRutasSalud } from './salud.js';

export function crearRouterV1(casos: CasosDeUso): Router {
  const router = Router();
  crearRutasSalud(casos)(router);
  return router;
}