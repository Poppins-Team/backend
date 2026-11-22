import type { RequestHandler, Router } from 'express';
import type { CasosDeUso } from '../../../application/use-cases.js';
import { authenticateRequest, requireActiveSession } from '../middlewares/authentication.js';
import { authorizeRequest } from '../middlewares/authorization.js';
import { assertUniqueRoutes, type RouteDefinition } from './route.js';

/** Lo único que necesita el router de los casos de uso de identidad. */
export type RouteGuards = Pick<CasosDeUso['identity'], 'authenticate' | 'authorize' | 'checkActiveSession'>;

/**
 * Monta las rutas declaradas con su cadena de middlewares:
 * [autenticación] → [autorización] → [sesión activa si es sensible] → handler. Las rutas anónimas van directo.
 * La autorización va antes de la consulta de sesión: niega sin hacer la llamada a Auth.
 */
export function mountRoutes(router: Router, routes: readonly RouteDefinition[], identity: RouteGuards): void {
  assertUniqueRoutes(routes);
  for (const r of routes) {
    const chain: RequestHandler[] = [];
    if (!r.roles.includes('anonymous')) {
      chain.push(authenticateRequest(identity.authenticate, { allowUnregistered: r.roles.includes('unregistered') }));
      chain.push(authorizeRequest(identity.authorize, {
        method: r.method, roles: r.roles, aal2: r.aal2, gate: r.gate, ...(r.levels ? { levels: r.levels } : {}),
      }));
      if (r.sensitive) chain.push(requireActiveSession(identity.checkActiveSession));
    }
    chain.push(r.handler);
    router[r.method](r.path, ...chain);
  }
}
