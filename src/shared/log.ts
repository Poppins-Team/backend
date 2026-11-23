/**
 * Puerto de registro estructurado (D-7). La implementación (pino) vive en infraestructura y redacta los campos
 * sensibles; el resto del código solo conoce esta interfaz.
 */
export interface Logger {
  debug(datos: Record<string, unknown>, mensaje?: string): void;
  info(datos: Record<string, unknown>, mensaje?: string): void;
  warn(datos: Record<string, unknown>, mensaje?: string): void;
  error(datos: Record<string, unknown>, mensaje?: string): void;
  /** Logger hijo que añade `campos` a cada línea (por ejemplo, el `correlationId`). */
  hijo(campos: Record<string, unknown>): Logger;
}

/** Logger que no escribe nada: para pruebas unitarias que no miran los logs. */
export const loggerNulo: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  hijo: () => loggerNulo,
};
