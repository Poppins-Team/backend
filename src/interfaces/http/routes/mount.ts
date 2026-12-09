import type { RequestHandler, Router } from 'express';
import type { UseCases } from '../../../application/use-cases.js';
import { authenticateRequest, requireActiveSession } from '../middlewares/authentication.js';
import { authorizeRequest } from '../middlewares/authorization.js';
import { requireAdminReason } from '../middlewares/admin-reason.js';
import { rejectLocationFields } from '../middlewares/no-location.js';
import { assertUniqueRoutes, type RouteDefinition } from './route.js';

/** Lo único que necesita el router de los casos de uso de identidad. */
export type RouteGuards = Pick<UseCases['identity'], 'authenticate' | 'authorize' | 'checkActiveSession'>;

/**
 * Monta las rutas declaradas con su cadena de middlewares:
 * [autenticación] → [autorización] → [sesión activa si es sensible] → [motivo del administrador, BACKEND-3] →
 * [sin ubicaciones, RN-13] → handler. Las
 * rutas anónimas van directo al guardia de ubicación.
 * La autorización va antes de la consulta de sesión: niega sin hacer la llamada a Auth.
 */
export function mountRoutes(router: Router, routes: readonly RouteDefinition[], identity: RouteGuards): void {
  assertUniqueRoutes(routes);
  for (const r of routes) {
    // Primero el límite de uso o la subida de la ruta (antes de gastar una llamada a Auth).
    const chain: RequestHandler[] = [...r.before];
    if (!r.roles.includes('anonymous')) {
      chain.push(authenticateRequest(identity.authenticate, { allowUnregistered: r.roles.includes('unregistered') }));
      chain.push(authorizeRequest(identity.authorize, {
        method: r.method, roles: r.roles, aal2: r.aal2, gate: r.gate, ...(r.skipConsent ? { skipConsent: true } : {}), ...(r.levels ? { levels: r.levels } : {}),
      }));
      if (r.sensitive) chain.push(requireActiveSession(identity.checkActiveSession));
      // Después de autorizar: sin aal2 la respuesta es 403 aunque falte el motivo (PB-31).
      if (r.reason) chain.push(requireAdminReason());
    }
    // Después de la subida (los campos de texto del multipart ya están en req.body) y antes del controlador.
    chain.push(rejectLocationFields());
    chain.push(r.handler);
    router[r.method](r.path, ...chain);
  }
}
