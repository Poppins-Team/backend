import type { Response } from 'express';
import type { ActorContext, AuthenticationResult } from '../../application/identity/contract.js';
import { InternalError } from '../../shared/errors.js';
import { nullLogger, type Logger } from '../../shared/log.js';

/** Datos por petición guardados en `res.locals` por los middlewares. */
interface PoppinsLocals {
  correlationId?: string;
  logger?: Logger;
  authentication?: AuthenticationResult;
  accessToken?: string;
}

function local(res: Response): PoppinsLocals {
  return res.locals as PoppinsLocals;
}

export function setCorrelationId(res: Response, id: string): void {
  local(res).correlationId = id;
}

/** Identificador de la petición; es también la `referencia` de las respuestas de error. */
export function getCorrelationId(res: Response): string {
  return local(res).correlationId ?? 'sin-referencia';
}

export function setLogger(res: Response, logger: Logger): void {
  local(res).logger = logger;
}

/** Logger con el `correlationId` de la petición ya incluido. */
export function getLogger(res: Response): Logger {
  return local(res).logger ?? nullLogger;
}

export function setAuthentication(res: Response, result: AuthenticationResult, accessToken: string): void {
  local(res).authentication = result;
  local(res).accessToken = accessToken;
}

/** Resultado de autenticar. Si la ruta no pasó por el middleware de autenticación es un error de programación. */
export function getAuthentication(res: Response): AuthenticationResult {
  const result = local(res).authentication;
  if (!result) throw new InternalError(undefined, undefined, new Error('Ruta sin autenticación'));
  return result;
}

/** Actor con perfil. Error de programación si la ruta es anónima o admite credenciales sin rol. */
export function getActor(res: Response): ActorContext {
  const result = getAuthentication(res);
  if (result.kind !== 'actor') throw new InternalError(undefined, undefined, new Error('La petición no tiene un actor con perfil'));
  return result.actor;
}

export function getAccessToken(res: Response): string {
  const token = local(res).accessToken;
  if (!token) throw new InternalError(undefined, undefined, new Error('Ruta sin autenticación'));
  return token;
}
