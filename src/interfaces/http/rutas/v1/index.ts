import { Router } from 'express';
import type { CasosDeUso } from '../../../../aplicacion/casos-de-uso.js';
import { crearRutasSalud } from './salud.js';

/** Router de `/api/v1`. Cada grupo de rutas se monta aquí. */
export function crearRouterV1(casos: CasosDeUso): Router {
  const router = Router();
  router.use(crearRutasSalud(casos));
  return router;
}
