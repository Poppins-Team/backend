import {
  Conflict,
  InternalError,
  ValidationError,
  isAppError,
  ExternalServiceUnavailable,
  type AppError,
} from '../../shared/errors.js';

/**
 * Traduce errores de PostgreSQL y de conexión a errores tipados (CP1.3). El texto de PostgreSQL **nunca** llega al
 * cliente: queda solo como `cause` (para el log del servidor).
 */
interface ErrorPg {
  code?: string;
  constraint?: string;
  detail?: string;
  message?: string;
}

export interface PgTranslations {
  /** Error específico para una restricción con nombre (por ejemplo `cupo_capacidad_check` → `Conflict('slot_full')`). */
  perConstraint?: Record<string, () => AppError>;
}

/** Mensajes que lanzan los triggers del esquema (`raise exception … using errcode = 'check_violation'`). */
const TRIGGERS: readonly [RegExp, () => AppError][] = [
  [/^El cupo .* no pertenece a la empresa de la reserva$/, () => new Conflict('El cupo no pertenece a la empresa de la reserva', 'slot_of_other_company')],
  [/^El personal .* no pertenece a la empresa de la reserva$/, () => new Conflict('El personal no pertenece a la empresa de la reserva', 'staff_of_other_company')],
  [/\(RN-04\)/, () => new Conflict('Solo el personal verificado puede asignarse', 'staff_not_verified')],
  [/^El responsable .* no pertenece a la empresa de la reserva$/, () => new Conflict('El responsable no pertenece a la empresa de la reserva', 'manager_of_other_company')],
  [/\(RN-05\)/, () => new Conflict('La reserva solo se confirma con un pago aprobado', 'payment_not_approved')],
  [/\(RN-02\)/, () => new Conflict('Solo se puede reseñar una reserva completada', 'booking_not_completed')],
];

/** Códigos que indican que la base de datos no está disponible: la operación falla cerrada (503). */
const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE',
  '08000', '08001', '08003', '08004', '08006', '57P01', '57P02', '57P03', '53300',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

export const RETRYABLE_CODES = new Set(['40001', '40P01']);

function asPgError(e: unknown): ErrorPg {
  return typeof e === 'object' && e !== null ? (e as ErrorPg) : {};
}

export function isRetryable(e: unknown): boolean {
  return RETRYABLE_CODES.has(asPgError(e).code ?? '');
}

export function translatePgError(e: unknown, translations: PgTranslations = {}): AppError {
  if (isAppError(e)) return e;
  const pg = asPgError(e);
  const code = pg.code ?? '';

  const specific = pg.constraint ? translations.perConstraint?.[pg.constraint] : undefined;
  if (specific) return withCause(specific(), e);

  switch (code) {
    case '23505':
      return withCause(new Conflict('Ya existe un registro con esos datos', 'duplicate'), e);
    case '23P01':
      return withCause(pg.constraint === 'ex_cupo_sin_solape'
        ? new Conflict('El cupo se solapa con otro de la empresa', 'slot_overlap')
        : new Conflict('El registro choca con otro existente', 'duplicate'), e);
    case '23503':
      return /still referenced/i.test(pg.detail ?? '')
        ? withCause(new Conflict('El registro está en uso y no se puede eliminar', 'in_use'), e)
        : withCause(new ValidationError('Una referencia no existe', undefined, 'nonexistent_reference'), e);
    case '23514': {
      if (!pg.constraint) {
        const trigger = TRIGGERS.find(([pattern]) => pattern.test(pg.message ?? ''));
        if (trigger) return withCause(trigger[1](), e);
      }
      return withCause(new ValidationError('Un valor no cumple las reglas del negocio', undefined, 'constraint_violation'), e);
    }
    case '23502':
      return withCause(new ValidationError('Falta un dato obligatorio', undefined, 'required_field'), e);
    case '22P02':
    case '22003':
    case '22007':
    case '22008':
      return withCause(new ValidationError('Un valor tiene un formato inválido', undefined, 'invalid_format'), e);
    case '40001':
    case '40P01':
      return withCause(new Conflict('La operación chocó con otra al mismo tiempo; intente de nuevo', 'concurrency_conflict'), e);
    case '57014':
      return new ExternalServiceUnavailable('La base de datos tardó demasiado en responder', 'db_timeout', e);
  }
  if (UNAVAILABLE_CODES.has(code) || /timeout exceeded when trying to connect|Connection terminated/i.test(pg.message ?? '')) {
    return new ExternalServiceUnavailable('La base de datos no está disponible', 'db_unavailable', e);
  }
  return new InternalError(undefined, undefined, e);
}

/** Conserva el error original como `cause` para el log, sin exponerlo al cliente. */
function withCause<T extends AppError>(error: T, cause: unknown): T {
  Object.defineProperty(error, 'cause', { value: cause, enumerable: false, configurable: true, writable: true });
  return error;
}
