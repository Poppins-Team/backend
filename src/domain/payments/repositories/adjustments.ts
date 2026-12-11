import type { Transaction } from '../../common/unit-of-work.js';
import type { SettlementState } from './admin-payments.js';

/** Cargo: descuenta del neto que se le paga a la empresa. Abono: lo suma (M-023). */
export type AdjustmentKind = 'cargo' | 'abono';

/** Un ajuste de dinero a una empresa (BACKEND-3 G8, `ajuste_financiero`). */
export interface Adjustment {
  adjustmentId: string;
  companyId: string;
  companyName: string;
  bookingId: string | null;
  bookingCode: string | null;
  kind: AdjustmentKind;
  amountCents: number;
  /** El motivo que escribió el administrador al crearlo. */
  reason: string;
  adminId: string;
  settlementState: SettlementState;
  settledAt: Date | null;
  voided: boolean;
  createdAt: Date;
}

export interface NewAdjustment {
  companyId: string;
  bookingId: string | null;
  kind: AdjustmentKind;
  amountCents: number;
  reason: string;
  adminId: string;
}

export interface AdjustmentFilter {
  companyId?: string;
  bookingId?: string;
  kind?: AdjustmentKind;
  settlementState?: SettlementState;
  voided?: boolean;
  /** Rango sobre la fecha de creación, `[from, to)`. */
  from?: Date;
  to?: Date;
}

/**
 * Ajustes de dinero (módulo payments, mandato **LE**, BACKEND-3 G8). Nunca se borran: se anulan mientras no estén
 * liquidados, y la liquidación de la empresa los marca `liquidada`.
 */
export interface FinancialAdjustments {
  create(a: NewAdjustment, tx: Transaction): Promise<string>;
  get(adjustmentId: string, tx?: Transaction): Promise<Adjustment | null>;
  /** Bloquea la fila (`for update`) para anularla sin carrera con la liquidación. */
  lock(adjustmentId: string, tx: Transaction): Promise<Adjustment | null>;
  /** `anulado = true` si sigue por liquidar y sin anular; false si no. */
  markVoided(adjustmentId: string, tx: Transaction): Promise<boolean>;
  list(filter: AdjustmentFilter, page: { limit: number; offset: number }): Promise<{ items: Adjustment[]; total: number }>;
  /** La empresa de la reserva; null si la reserva no existe. */
  bookingCompany(bookingId: string, tx: Transaction): Promise<string | null>;
  /** Los ajustes por liquidar y sin anular de esas empresas, bloqueados (`for update`), en orden de creación. */
  lockPending(companyIds: readonly string[], tx: Transaction): Promise<Adjustment[]>;
  /** `liquidada` + `fecha_liquidacion` para los ajustes dados; devuelve esa fecha (la de la transacción). */
  markSettled(adjustmentIds: readonly string[], tx: Transaction): Promise<Date>;
  /** Los ajustes creados ese día en la zona del negocio (conciliación: se muestran aparte de los pagos). */
  createdOn(day: string, timeZone: string): Promise<Adjustment[]>;
}
