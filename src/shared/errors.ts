/**
 * Errores tipados de la aplicación (CP1.2). Cada uno sabe su código HTTP y un código estable para el cliente.
 * La capa HTTP los traduce a `{ error: { codigo, mensaje, referencia } }`. El texto de `mensaje` se muestra al
 * cliente: nunca debe llevar datos internos (SQL, rutas, trazas, secretos).
 */
export abstract class AppError extends Error {
  abstract readonly httpStatus: number;
  readonly code: string;
  /** Datos adicionales seguros para el cliente (por ejemplo, los campos inválidos). */
  readonly details: unknown;

  protected constructor(code: string, message: string, details?: unknown, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  readonly httpStatus = 400;
  constructor(message = 'La petición no es válida', details?: unknown, code = 'validation_error') {
    super(code, message, details);
  }
}

export class Unauthenticated extends AppError {
  readonly httpStatus = 401;
  constructor(message = 'Se requiere autenticación', code = 'unauthenticated') {
    super(code, message);
  }
}

export class Forbidden extends AppError {
  readonly httpStatus = 403;
  constructor(message = 'No tiene permiso para esta operación', code = 'forbidden') {
    super(code, message);
  }
}

export class NotFound extends AppError {
  readonly httpStatus = 404;
  constructor(message = 'Recurso no encontrado', code = 'not_found') {
    super(code, message);
  }
}

/** Conflicto de estado o de integridad. `code` permite códigos de negocio (por ejemplo `slot_full`). */
export class Conflict extends AppError {
  readonly httpStatus = 409;
  constructor(message = 'La operación entra en conflicto con el estado actual', code = 'conflict', details?: unknown) {
    super(code, message, details);
  }
}

export class PayloadTooLarge extends AppError {
  readonly httpStatus = 413;
  constructor(message = 'El cuerpo de la petición supera el tamaño permitido', code = 'payload_too_large') {
    super(code, message);
  }
}

export class RateLimitExceeded extends AppError {
  readonly httpStatus = 429;
  constructor(message = 'Demasiadas peticiones; intente más tarde', code = 'rate_limit_exceeded') {
    super(code, message);
  }
}

/** Un servicio externo no respondió: la operación falla cerrada (RS-22). */
export class ExternalServiceUnavailable extends AppError {
  readonly httpStatus = 503;
  constructor(message = 'Un servicio necesario no está disponible; intente más tarde', code = 'service_unavailable', cause?: unknown) {
    super(code, message, undefined, { cause: cause });
  }
}

export class InternalError extends AppError {
  readonly httpStatus = 500;
  constructor(message = 'Ocurrió un error interno', code = 'internal_error', cause?: unknown) {
    super(code, message, undefined, { cause: cause });
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}
