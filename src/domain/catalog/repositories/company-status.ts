import type { Transaccion } from '../../common/unit-of-work.js';

/** Enum `estado_operativo_empresa`. */
export type CompanyOperationalState = 'pendiente' | 'certificada' | 'suspendida';

/**
 * Estado operativo y comisión de la empresa que decide un administrador (módulo catalog, mandato **LE**, CP6.1 y
 * CP6.3). Siempre con la fila bloqueada.
 */
export interface CompanyStatusChanges {
  /** Bloquea la empresa (`for update`). Null si no existe. */
  lock(companyId: string, tx: Transaccion): Promise<{ state: CompanyOperationalState; commissionRate: number | null } | null>;
  /** Al certificar por primera vez fija `fecha_certificacion`; reactivar conserva la original. */
  setState(companyId: string, state: CompanyOperationalState, tx: Transaccion): Promise<void>;
  /** Comisión propia de la empresa (porcentaje 0–100) o null para usar la general. */
  setCommission(companyId: string, rate: number | null, tx: Transaccion): Promise<void>;
}
