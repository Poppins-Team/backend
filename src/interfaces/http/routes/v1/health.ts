import { Router } from 'express';
import type { CasosDeUso } from '../../../../application/use-cases.js';
import { crearControladorPreparacion, crearControladorSalud } from '../../controllers/health/health-controller.js';

export function crearRutasSalud(casos: CasosDeUso): Router {
  const router = Router();
  router.get('/salud', crearControladorSalud(casos.salud.consultar));
  router.get('/salud/listo', crearControladorPreparacion(casos.salud.consultarPreparacion));
  return router;
}
