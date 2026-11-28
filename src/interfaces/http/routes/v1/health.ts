import type { UseCases } from '../../../../application/use-cases.js';
import { createReadinessController, createHealthController } from '../../controllers/health/health-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Vivacidad y preparación: públicas (las consultan el orquestador y el balanceador). */
export function healthRoutes(cases: UseCases): RouteDefinition[] {
  return [
    route({ method: 'get', path: '/salud', roles: ['anonymous'], handler: createHealthController(cases.health.query) }),
    route({ method: 'get', path: '/salud/listo', roles: ['anonymous'], handler: createReadinessController(cases.health.queryReadiness) }),
  ];
}
