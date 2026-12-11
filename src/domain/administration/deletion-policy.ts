/**
 * BACKEND-3 §3.6 (regla de borrado, en un solo lugar): una entidad con historial no se borra físicamente; se desactiva
 * o se suspende, y el `DELETE` responde 409 `has_history` con esa indicación. Lo que no tiene dependencias sí se borra.
 *
 * Aquí está, por entidad, la lista de tablas que cuentan como historial y la alternativa. La política es pura: el
 * repositorio de historial dice qué tablas tienen filas que apuntan al registro y `deletionVerdict` decide.
 *
 * Las cuentas (hogar, responsable, personal, administrador) no pasan por aquí: con historial se anonimizan (D-22).
 * Las zonas y los cupos de una empresa conservan sus reglas y códigos propios (`zone_has_staff`, `slot_has_bookings`):
 * el administrador usa los mismos casos de uso que la empresa (§3.1).
 */
export type Alternative = 'desactivar' | 'suspender';

export interface DeletionRule {
  /** Tablas cuyas filas impiden el borrado físico. */
  history: readonly string[];
  /** Qué hacer en vez de borrar. */
  instead: Alternative;
}

export const DELETION_RULES = {
  /**
   * Una empresa con reservas, cupos, verificaciones o ajustes de dinero (G8) se suspende (sus pagos y tickets cuelgan
   * de las reservas).
   */
  empresa: { history: ['reserva', 'cupo', 'verificacion_empresa', 'ajuste_financiero'], instead: 'suspender' },
  /** G2: un sector que usa una zona o una dirección se desactiva (deja de salir en la lista pública). */
  sector: { history: ['zona_empresa', 'direccion'], instead: 'desactivar' },
} as const satisfies Record<string, DeletionRule>;

export type DeletableEntity = keyof typeof DELETION_RULES;

export type DeletionVerdict =
  | { kind: 'allowed' }
  | { kind: 'has_history'; dependents: string[]; instead: Alternative };

/** `found`: las tablas del historial que tienen al menos una fila del registro (las demás se ignoran). */
export function deletionVerdict(entity: DeletableEntity, found: readonly string[]): DeletionVerdict {
  const rule: DeletionRule = DELETION_RULES[entity];
  const dependents = rule.history.filter((t) => found.includes(t));
  return dependents.length === 0 ? { kind: 'allowed' } : { kind: 'has_history', dependents, instead: rule.instead };
}

/** Texto para el cliente: qué hacer en vez de borrar. */
export const ALTERNATIVE_MESSAGES: Readonly<Record<Alternative, string>> = {
  desactivar: 'Tiene historial y no se puede borrar: desactívelo',
  suspender: 'Tiene historial y no se puede borrar: suspéndalo',
};
