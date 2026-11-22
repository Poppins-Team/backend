import type { RequestHandler, Router } from 'express';
import type { CasosDeUso } from '../../../application/use-cases.js';
import { authenticateRequest, requireActiveSession } from '../middlewares/authentication.js';
import { assertUniqueRoutes, type RouteDefinition } from './route.js';

/**
 * Monta las rutas declaradas con su cadena de middlewares:
 * [autenticación si no es anónima] → [sesión activa si es sensible] → handler.
 * La autorización por rol, nivel, aal2 y puertas se agrega en CP2.2.
 */
export function mountRoutes(router: Router, routes: readonly RouteDefinition[], identity: CasosDeUso['identity']): void {
  assertUniqueRoutes(routes);
  for (const r of routes) {
    const chain: RequestHandler[] = [];
    if (!r.roles.includes('anonymous')) {
      chain.push(authenticateRequest(identity.authenticate, { allowUnregistered: r.roles.includes('unregistered') }));
      if (r.sensitive) chain.push(requireActiveSession(identity.checkActiveSession));
    }
    chain.push(r.handler);
    router[r.method](r.path, ...chain);
  }
}
