import type { CasosDeUso } from '../../../../application/use-cases.js';
import { closeSessionsController, updateOwnCredentialsController } from '../../controllers/identity/own-account-controller.js';
import { route, type RouteDefinition, type RouteRole } from '../route.js';

const ALL_ROLES: readonly RouteRole[] = ['hogar', 'responsable', 'personal', 'administrador'];

/**
 * Cuenta propia (CP2.3). Sensibles: consultan la sesión real en Auth (RS-04). El responsable de una empresa
 * pendiente también entra: es parte de `/yo` (D-30).
 */
export function ownAccountRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({
      method: 'patch', path: '/yo/credenciales', roles: ALL_ROLES, sensitive: true, gate: 'pending-company-read',
      handler: updateOwnCredentialsController(casos.identity.accounts),
    }),
    route({
      method: 'post', path: '/yo/cerrar-sesiones', roles: ALL_ROLES, sensitive: true, gate: 'pending-company-read',
      handler: closeSessionsController(casos.identity.accounts),
    }),
  ];
}
