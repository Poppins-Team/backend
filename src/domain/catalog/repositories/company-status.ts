import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `estado_operativo_empresa`. */
export type CompanyOperationalState = 'pendiente' | 'certificada' | 'suspendida';

/** Qué hacer con las reservas vivas de una empresa al suspenderla (DEC-04). */
export type BookingPolicy = 'mantener' | 'cancelar';

/**
 * Estado operativo y comisión de la empresa que decide un administrador (módulo catalog, mandato **LE**, CP6.1 y
 * CP6.3). Siempre con la fila bloqueada.
 */
export interface CompanyStatusChanges {
  /** Bloquea la empresa (`for update`). Null si no existe. */
  lock(companyId: string, tx: Transaction): Promise<{ state: CompanyOperationalState; commissionRate: number | null } | null>;
  /** Al certificar por primera vez fija `fecha_certificacion`; reactivar conserva la original. */
  setState(companyId: string, state: CompanyOperationalState, tx: Transaction): Promise<void>;
  /** Suspensión (DEC-04): guarda `fecha_suspension` (ahora) y la política elegida; null si no había reservas vivas. */
  markSuspended(companyId: string, policy: BookingPolicy | null, tx: Transaction): Promise<void>;
  /** Reactivar borra la fecha y la política. */
  clearSuspension(companyId: string, tx: Transaction): Promise<void>;
  /** Cuándo y con qué política se suspendió (sin bloquear); null si no está suspendida. */
  suspension(companyId: string, tx?: Transaction): Promise<{ since: Date; policy: BookingPolicy | null } | null>;
  /** Comisión propia de la empresa (porcentaje 0–100) o null para usar la general. */
  setCommission(companyId: string, rate: number | null, tx: Transaction): Promise<void>;
}
