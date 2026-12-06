import type { UseCases } from '../../../../application/use-cases.js';
import { acceptPolicyController, getMeController, requestErasureController, updateMeController } from '../../controllers/identity/me-controller.js';
import { route, type RouteDefinition, type RouteRole } from '../route.js';

const ALL_ROLES: readonly RouteRole[] = ['hogar', 'responsable', 'personal', 'administrador'];

/** Perfil propio (CP2.4). El responsable de una empresa pendiente también entra a /yo (D-30). */
export function meRoutes(cases: UseCases): RouteDefinition[] {
  const profile = cases.identity.profile;
  return [
    route({ method: 'get', path: '/yo', roles: ALL_ROLES, gate: 'pending-company-read', handler: getMeController(profile) }),
    route({ method: 'patch', path: '/yo', roles: ALL_ROLES, gate: 'pending-company-read', handler: updateMeController(profile) }),
    route({ method: 'post', path: '/yo/consentimiento', roles: ALL_ROLES, gate: 'pending-company-read', skipConsent: true, handler: acceptPolicyController(profile) }),
    // D-39: el hogar pide la supresión; un administrador de operaciones la ejecuta con el servicio de cuentas.
    route({ method: 'post', path: '/yo/solicitud-supresion', roles: ['hogar'], handler: requestErasureController(profile) }),
  ];
}
