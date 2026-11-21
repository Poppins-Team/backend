import { pino, type DestinationStream, type Logger as Pino } from 'pino';
import type { Logger } from '../../compartido/log.js';

/**
 * Logger JSON con pino (D-7) y redacción de campos sensibles (RS-22). Los campos se redactan a cualquier
 * profundidad hasta 3 niveles (`campo`, `*.campo`, `*.*.campo`, `*.*.*.campo`).
 */
export const CAMPOS_SENSIBLES = [
  'authorization',
  'cookie',
  'password',
  'contrasena',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'token_pasarela',
  'secreto',
  'llave',
  'apikey',
  'documento_identidad',
  'numero_cuenta',
  'ultimos_digitos',
  'cvv',
  'tarjeta',
  'numero_tarjeta',
] as const;

/** Todas las claves son ASCII; el código nunca usa claves con tildes o ñ. */
function rutasRedactadas(): string[] {
  return CAMPOS_SENSIBLES.flatMap((campo) => [campo, `*.${campo}`, `*.*.${campo}`, `*.*.*.${campo}`]);
}

export interface OpcionesLoggerPino {
  nivel: string;
  /** Destino alternativo (por ejemplo, un búfer en memoria en las pruebas). Por defecto, stdout. */
  destino?: DestinationStream;
  /** Campos fijos de cada línea (por ejemplo `{ servicio: 'api' }`). */
  base?: Record<string, unknown>;
}

class LoggerPino implements Logger {
  constructor(private readonly p: Pino) {}
  debug(datos: Record<string, unknown>, mensaje?: string): void { this.p.debug(datos, mensaje); }
  info(datos: Record<string, unknown>, mensaje?: string): void { this.p.info(datos, mensaje); }
  warn(datos: Record<string, unknown>, mensaje?: string): void { this.p.warn(datos, mensaje); }
  error(datos: Record<string, unknown>, mensaje?: string): void { this.p.error(datos, mensaje); }
  hijo(campos: Record<string, unknown>): Logger { return new LoggerPino(this.p.child(campos)); }
}

export function crearLoggerPino(opciones: OpcionesLoggerPino): Logger {
  const instancia = pino(
    {
      level: opciones.nivel,
      base: opciones.base ?? {},
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: rutasRedactadas(), censor: '[redactado]' },
      serializers: { err: pino.stdSerializers.err, error: pino.stdSerializers.err },
      formatters: { level: (etiqueta) => ({ nivel: etiqueta }) },
      messageKey: 'mensaje',
    },
    opciones.destino,
  );
  return new LoggerPino(instancia);
}
