import { Router } from 'express';
import type { CasosDeUso } from '../../../../aplicacion/casos-de-uso.js';
import { crearControladorPreparacion, crearControladorSalud } from '../../controladores/salud/controlador-salud.js';

export function crearRutasSalud(casos: CasosDeUso): Router {
  const router = Router();
  router.get('/salud', crearControladorSalud(casos.salud.consultar));
  router.get('/salud/listo', crearControladorPreparacion(casos.salud.consultarPreparacion));
  return router;
}
