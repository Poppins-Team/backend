import { Router } from 'express';
import type { CasosDeUso } from '../../../../application/use-cases.js';
import { mountRoutes } from '../mount.js';
import type { RouteDefinition } from '../route.js';
import { healthRoutes } from './health.js';

/** Todas las rutas de /api/v1 con sus metadatos. Cada checkpoint agrega aquí su grupo. */
export function v1Routes(casos: CasosDeUso): RouteDefinition[] {
  return [...healthRoutes(casos)];
}

/** Router de `/api/v1`. */
export function crearRouterV1(casos: CasosDeUso): Router {
  const router = Router();
  mountRoutes(router, v1Routes(casos), casos.identity);
  return router;
}
