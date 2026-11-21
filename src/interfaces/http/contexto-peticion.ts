import type { Response } from 'express';
import { loggerNulo, type Logger } from '../../compartido/log.js';

/** Datos por petición guardados en `res.locals` por los middlewares. */
interface LocalesPoppins {
  correlationId?: string;
  logger?: Logger;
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
