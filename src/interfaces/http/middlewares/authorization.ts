import type { RequestHandler } from 'express';
import type { AccessRequirement, Authorize } from '../../../application/identity/contract.js';
import { getAccessToken, getAuthentication, setAuthentication } from '../request-context.js';

/**
 * Autoriza la petición (CP2.2): rol, nivel, aal2 y puertas de estado, con negación por defecto (RS-06). Va después
 * de autenticar. Una credencial sin rol ya fue filtrada por la autenticación (solo llega a rutas `unregistered`).
 */
export function authorizeRequest(authorize: Authorize, requirement: AccessRequirement): RequestHandler {
  return async (_req, res, next) => {
    try {
      const authentication = getAuthentication(res);
      if (authentication.kind === 'actor') {
        const actor = await authorize(authentication.actor, requirement);
        setAuthentication(res, { kind: 'actor', actor }, getAccessToken(res));
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
