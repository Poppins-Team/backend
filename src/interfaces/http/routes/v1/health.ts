import type { CasosDeUso } from '../../../../application/use-cases.js';
import { crearControladorPreparacion, crearControladorSalud } from '../../controllers/health/health-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Vivacidad y preparación: públicas (las consultan el orquestador y el balanceador). */
export function healthRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({ method: 'get', path: '/salud', roles: ['anonymous'], handler: crearControladorSalud(casos.salud.consultar) }),
    route({ method: 'get', path: '/salud/listo', roles: ['anonymous'], handler: crearControladorPreparacion(casos.salud.consultarPreparacion) }),
  ];
}
