import { pino, type DestinationStream, type Logger as Pino } from 'pino';
import type { Logger } from '../../shared/log.js';

/**
 * Logger JSON con pino (D-7) y redacción de campos sensibles (RS-22). Los campos se redactan a cualquier
 * profundidad hasta 3 niveles (`campo`, `*.campo`, `*.*.campo`, `*.*.*.campo`).
 */
export const SENSITIVE_FIELDS = [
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
  // Los mismos datos con los nombres internos en inglés (las claves en español siguen llegando en el JSON de los
  // clientes y en las filas de la base).
  'secret',
  'signatureSecret',
  'encryptionKey',
  'serviceRoleKey',
  'gatewayToken',
  'methodToken',
  'accountNumber',
  'lastDigits',
  'card',
  'cardNumber',
] as const;

/** Todas las claves son ASCII; el código nunca usa claves con tildes o ñ. */
function redactedRoutes(): string[] {
  return SENSITIVE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`, `*.*.*.${field}`]);
}

export interface PinoLoggerOptions {
  level: string;
  /** Destino alternativo (por ejemplo, un búfer en memoria en las pruebas). Por defecto, stdout. */
  destination?: DestinationStream;
  /** Campos fijos de cada línea (por ejemplo `{ servicio: 'api' }`). */
  base?: Record<string, unknown>;
}

class LoggerPino implements Logger {
  constructor(private readonly p: Pino) {}
  debug(data: Record<string, unknown>, message?: string): void { this.p.debug(data, message); }
  info(data: Record<string, unknown>, message?: string): void { this.p.info(data, message); }
  warn(data: Record<string, unknown>, message?: string): void { this.p.warn(data, message); }
  error(data: Record<string, unknown>, message?: string): void { this.p.error(data, message); }
  child(fields: Record<string, unknown>): Logger { return new LoggerPino(this.p.child(fields)); }
}

export function createPinoLogger(options: PinoLoggerOptions): Logger {
  const instance = pino(
    {
      level: options.level,
      base: options.base ?? {},
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: redactedRoutes(), censor: '[redactado]' },
      serializers: { err: pino.stdSerializers.err, error: pino.stdSerializers.err },
      formatters: { level: (tag) => ({ level: tag }) },
      messageKey: 'msg',
    },
    options.destination,
  );
  return new LoggerPino(instance);
}
