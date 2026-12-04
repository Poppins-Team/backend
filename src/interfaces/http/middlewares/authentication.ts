import type { RequestHandler, Response } from 'express';
import type { Authenticate, CheckActiveSession } from '../../../application/identity/contract.js';
import { Unauthenticated, Forbidden } from '../../../shared/errors.js';
import { getAccessToken, setAuthentication } from '../request-context.js';

/** `Bearer` + un espacio + un JWT de tres partes en base64url (RS-01). Cualquier otra forma se rechaza. */
const BEARER_JWT = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/;

/** RFC 6750: un 401 indica al cliente el esquema esperado. */
function challengeOn401(res: Response, error: unknown): void {
  if ((error as { httpStatus?: unknown } | null)?.httpStatus === 401) res.set('WWW-Authenticate', 'Bearer');
}

/**
 * Autentica la petición (CP2.1): verifica el JWT y arma el contexto del actor con su perfil. Una credencial válida
 * sin rol (Google sin completar, D-33) solo pasa en las rutas que la admiten.
 */
export function authenticateRequest(authenticate: Authenticate, options: { allowUnregistered: boolean }): RequestHandler {
  return async (req, res, next) => {
    const match = BEARER_JWT.exec(req.get('authorization') ?? '');
    if (!match?.[1]) {
      res.set('WWW-Authenticate', 'Bearer');
      next(new Unauthenticated());
      return;
    }
    const token = match[1];
    try {
      const result = await authenticate(token);
      if (result.kind === 'unregistered' && !options.allowUnregistered) {
        next(new Forbidden('Complete su registro para continuar', 'registration_incomplete'));
        return;
      }
      setAuthentication(res, result, token);
      next();
    } catch (error) {
      challengeOn401(res, error);
      next(error);
    }
  };
}

/** En rutas sensibles: el token debe seguir respaldado por una sesión activa en Auth (RS-04). */
export function requireActiveSession(checkActiveSession: CheckActiveSession): RequestHandler {
  return async (_req, res, next) => {
    try {
      await checkActiveSession(getAccessToken(res));
      next();
    } catch (error) {
      challengeOn401(res, error);
      next(error);
    }
  };
}
