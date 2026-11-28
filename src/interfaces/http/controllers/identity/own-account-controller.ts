import type { RequestHandler } from 'express';
import type { AccountService } from '../../../../application/identity/contract.js';
import { getAccessToken, getActor } from '../../request-context.js';
import { closeSessionsSchema, ownCredentialsSchema } from '../../schemas/identity/own-account.schema.js';
import { parseBody } from '../../validation.js';

/** `PATCH /yo/credenciales` (equivalente propio de `actualizar-usuario`, §6.3). */
export function updateOwnCredentialsController(accounts: AccountService): RequestHandler {
  return async (req, res) => {
    const body = parseBody(ownCredentialsSchema, req);
    await accounts.updateOwnCredentials(getActor(res), getAccessToken(res), {
      ...(body.correo !== undefined ? { email: body.correo } : {}),
      ...(body.contrasena !== undefined ? { password: body.contrasena } : {}),
    });
    res.status(204).end();
  };
}

/** `POST /yo/cerrar-sesiones` (RS-03). */
export function closeSessionsController(accounts: AccountService): RequestHandler {
  return async (req, res) => {
    const body = parseBody(closeSessionsSchema, req);
    await accounts.closeSessions(getActor(res), getAccessToken(res), body.alcance);
    res.status(204).end();
  };
}
