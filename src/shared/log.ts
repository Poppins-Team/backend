/**
 * Puerto de registro estructurado (D-7). La implementación (pino) vive en infraestructura y redacta los campos
 * sensibles; el resto del código solo conoce esta interfaz.
 */
export interface Logger {
  debug(data: Record<string, unknown>, message?: string): void;
  info(data: Record<string, unknown>, message?: string): void;
  warn(data: Record<string, unknown>, message?: string): void;
  error(data: Record<string, unknown>, message?: string): void;
  /** Logger hijo que añade `fields` a cada línea (por ejemplo, el `correlationId`). */
  child(fields: Record<string, unknown>): Logger;
}

/** Logger que no escribe nada: para pruebas unitarias que no miran los logs. */
export const nullLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => nullLogger,
};
