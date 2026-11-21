import {
  Conflicto,
  ErrorInterno,
  ErrorValidacion,
  esErrorAplicacion,
  ServicioExternoNoDisponible,
  type ErrorAplicacion,
} from '../../compartido/errores.js';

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

export interface TraduccionesPg {
  /** Error específico para una restricción con nombre (por ejemplo `cupo_capacidad_check` → `Conflicto('cupo_agotado')`). */
  porRestriccion?: Record<string, () => ErrorAplicacion>;
}

/** Mensajes que lanzan los triggers del esquema (`raise exception … using errcode = 'check_violation'`). */
const TRIGGERS: readonly [RegExp, () => ErrorAplicacion][] = [
  [/^El cupo .* no pertenece a la empresa de la reserva$/, () => new Conflicto('El cupo no pertenece a la empresa de la reserva', 'cupo_de_otra_empresa')],
  [/^El personal .* no pertenece a la empresa de la reserva$/, () => new Conflicto('El personal no pertenece a la empresa de la reserva', 'personal_de_otra_empresa')],
  [/\(RN-04\)/, () => new Conflicto('Solo el personal verificado puede asignarse', 'personal_no_verificado')],
  [/^El responsable .* no pertenece a la empresa de la reserva$/, () => new Conflicto('El responsable no pertenece a la empresa de la reserva', 'responsable_de_otra_empresa')],
  [/\(RN-05\)/, () => new Conflicto('La reserva solo se confirma con un pago aprobado', 'pago_no_aprobado')],
  [/\(RN-02\)/, () => new Conflicto('Solo se puede reseñar una reserva completada', 'reserva_no_completada')],
];

/** Códigos que indican que la base de datos no está disponible: la operación falla cerrada (503). */
const CODIGOS_SIN_SERVICIO = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE',
  '08000', '08001', '08003', '08004', '08006', '57P01', '57P02', '57P03', '53300',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

export const CODIGOS_REINTENTABLES = new Set(['40001', '40P01']);

function comoErrorPg(e: unknown): ErrorPg {
  return typeof e === 'object' && e !== null ? (e as ErrorPg) : {};
}

export function esReintentable(e: unknown): boolean {
  return CODIGOS_REINTENTABLES.has(comoErrorPg(e).code ?? '');
}

export function traducirErrorPg(e: unknown, traducciones: TraduccionesPg = {}): ErrorAplicacion {
  if (esErrorAplicacion(e)) return e;
  const pg = comoErrorPg(e);
  const codigo = pg.code ?? '';

  const especifico = pg.constraint ? traducciones.porRestriccion?.[pg.constraint] : undefined;
  if (especifico) return conCausa(especifico(), e);

  switch (codigo) {
    case '23505':
      return conCausa(new Conflicto('Ya existe un registro con esos datos', 'duplicado'), e);
    case '23503':
      return /still referenced/i.test(pg.detail ?? '')
        ? conCausa(new Conflicto('El registro está en uso y no se puede eliminar', 'en_uso'), e)
        : conCausa(new ErrorValidacion('Una referencia no existe', undefined, 'referencia_inexistente'), e);
    case '23514': {
      if (!pg.constraint) {
        const trigger = TRIGGERS.find(([patron]) => patron.test(pg.message ?? ''));
        if (trigger) return conCausa(trigger[1](), e);
      }
      return conCausa(new ErrorValidacion('Un valor no cumple las reglas del negocio', undefined, 'restriccion_incumplida'), e);
    }
    case '23502':
      return conCausa(new ErrorValidacion('Falta un dato obligatorio', undefined, 'dato_obligatorio'), e);
    case '22P02':
    case '22003':
    case '22007':
    case '22008':
      return conCausa(new ErrorValidacion('Un valor tiene un formato inválido', undefined, 'formato_invalido'), e);
    case '40001':
    case '40P01':
      return conCausa(new Conflicto('La operación chocó con otra al mismo tiempo; intente de nuevo', 'concurrencia'), e);
    case '57014':
      return new ServicioExternoNoDisponible('La base de datos tardó demasiado en responder', 'bd_tiempo_agotado', e);
  }
  if (CODIGOS_SIN_SERVICIO.has(codigo) || /timeout exceeded when trying to connect|Connection terminated/i.test(pg.message ?? '')) {
    return new ServicioExternoNoDisponible('La base de datos no está disponible', 'bd_no_disponible', e);
  }
  return new ErrorInterno(undefined, undefined, e);
}

/** Conserva el error original como `cause` para el log, sin exponerlo al cliente. */
function conCausa<T extends ErrorAplicacion>(error: T, causa: unknown): T {
  Object.defineProperty(error, 'cause', { value: causa, enumerable: false, configurable: true, writable: true });
  return error;
}
