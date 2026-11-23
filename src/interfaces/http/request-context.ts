import type { Response } from 'express';
import type { ActorContext, AuthenticationResult } from '../../application/identity/contract.js';
import { ErrorInterno } from '../../shared/errors.js';
import { loggerNulo, type Logger } from '../../shared/log.js';

/** Datos por petición guardados en `res.locals` por los middlewares. */
interface LocalesPoppins {
  correlationId?: string;
  logger?: Logger;
  authentication?: AuthenticationResult;
  accessToken?: string;
}

function locales(res: Response): LocalesPoppins {
  return res.locals as LocalesPoppins;
}

export function fijarCorrelacion(res: Response, id: string): void {
  locales(res).correlationId = id;
}

/** Identificador de la petición; es también la `referencia` de las respuestas de error. */
export function obtenerCorrelacion(res: Response): string {
  return locales(res).correlationId ?? 'sin-referencia';
}

export function fijarLogger(res: Response, logger: Logger): void {
  locales(res).logger = logger;
}

/** Logger con el `correlationId` de la petición ya incluido. */
export function obtenerLogger(res: Response): Logger {
  return locales(res).logger ?? loggerNulo;
}

export function setAuthentication(res: Response, result: AuthenticationResult, accessToken: string): void {
  locales(res).authentication = result;
  locales(res).accessToken = accessToken;
}

/** Resultado de autenticar. Si la ruta no pasó por el middleware de autenticación es un error de programación. */
export function getAuthentication(res: Response): AuthenticationResult {
  const result = locales(res).authentication;
  if (!result) throw new ErrorInterno(undefined, undefined, new Error('Ruta sin autenticación'));
  return result;
}

/** Actor con perfil. Error de programación si la ruta es anónima o admite credenciales sin rol. */
export function getActor(res: Response): ActorContext {
  const result = getAuthentication(res);
  if (result.kind !== 'actor') throw new ErrorInterno(undefined, undefined, new Error('La petición no tiene un actor con perfil'));
  return result.actor;
}

export function getAccessToken(res: Response): string {
  const token = locales(res).accessToken;
  if (!token) throw new ErrorInterno(undefined, undefined, new Error('Ruta sin autenticación'));
  return token;
}
