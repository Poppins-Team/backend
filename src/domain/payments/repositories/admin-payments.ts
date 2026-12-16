import type { SortDirection } from '../../../shared/list-query.js';
import type { Transaction } from '../../common/unit-of-work.js';
import type { PaymentMethodType } from './payment-methods.js';

export type PaymentState = 'pendiente' | 'aprobado' | 'rechazado' | 'reembolsado';
export type SettlementState = 'por_liquidar' | 'liquidada';

/** El pago bloqueado para un reembolso de administración (CP6.3). */
export interface RefundablePayment {
  paymentId: string;
  bookingId: string;
  state: PaymentState;
  chargedCents: number;
  /** Subtotal sin ITBIS de la reserva: la base de la comisión (DC-2). */
  subtotalCents: number;
  refundedCents: number;
  /** `referencia_transaccion` del cobro aprobado; null si nunca llegó a la pasarela. */
  reference: string | null;
  settlementState: SettlementState;
  /** `empresa.tasa_comision` de la empresa de la reserva; null = la comisión general (D-26). */
  commissionRate: number | null;
}

export interface SettlementCandidate {
  paymentId: string;
  state: PaymentState;
  settlementState: SettlementState;
  bookingState: string;
  /** BACKEND-3 G8: la empresa de la reserva y el neto del pago, para el detalle de la liquidación. */
  companyId: string;
  netCents: number;
}

/**
 * Cambios de administración sobre `pago` (módulo payments, mandato **LE**, CP6.3). Un pago nunca se borra (RN-17):
 * solo se acumula `monto_reembolsado` y se marca la liquidación.
 */
export interface AdminPaymentChanges {
  lockForRefund(paymentId: string, tx: Transaction): Promise<RefundablePayment | null>;
  /**
   * Suma `amountCents` a `monto_reembolsado` y deja la comisión y el neto recalculados sobre lo retenido (misma regla
   * que §7.4); con `full` pasa a `reembolsado`.
   */
  recordRefund(paymentId: string, r: { amountCents: number; full: boolean; commissionCents: number; netCents: number }, tx: Transaction): Promise<void>;
  /** Bloquea los pagos pedidos (los que existan) con el estado de su reserva. */
  lockForSettlement(paymentIds: readonly string[], tx: Transaction): Promise<SettlementCandidate[]>;
  /** `liquidada` + `fecha_liquidacion` para los pagos dados. */
  markSettled(paymentIds: readonly string[], tx: Transaction): Promise<void>;
}

export interface AdminPaymentSummary {
  paymentId: string;
  bookingId: string;
  bookingCode: string;
  companyId: string;
  companyName: string;
  state: PaymentState;
  settlementState: SettlementState;
  methodType: PaymentMethodType;
  chargedCents: number;
  commissionCents: number;
  netCents: number;
  refundedCents: number;
  transactionDate: Date | null;
  createdAt: Date;
}

/** Un intento contra la pasarela: referencia y resultado, nunca tokens (RS-15). */
export interface AdminPaymentAttempt {
  reference: string | null;
  result: string;
  reason: string | null;
  createdAt: Date;
}

export interface AdminPaymentDetail extends AdminPaymentSummary {
  reference: string | null;
  bookingState: string;
  settledAt: Date | null;
  attempts: AdminPaymentAttempt[];
}

/** Reembolso que el worker aún no pudo hacer ante la pasarela (evento `reembolso_requerido` sin publicar, D-28). */
export interface PendingRefund {
  eventId: string;
  bookingId: string;
  bookingCode: string;
  paymentId: string | null;
  amountCents: number;
  eventState: string;
  tries: number;
  lastError: string | null;
  createdAt: Date;
}

export interface ReconciliationRow {
  paymentId: string;
  bookingCode: string;
  reference: string | null;
  state: PaymentState;
  chargedCents: number;
}

export interface AdminPaymentSummaryTotals {
  grossCents: number;
  commissionCents: number;
  netCents: number;
  refundedCents: number;
  count: number;
}

/** Lecturas de pagos para el administrador (módulo payments, mandato **L**, CP6.3). */
export interface AdminPaymentFilter {
  state?: PaymentState;
  from?: Date;
  to?: Date;
  companyId?: string;
  settlementState?: SettlementState;
  /** Código de la reserva del pago, exacto (sin mayúsculas). */
  bookingCode?: string;
  sort?: 'transactionDate' | 'amount';
  direction?: SortDirection;
}

export interface AdminPaymentQueries {
  list(filter: AdminPaymentFilter, page: { limit: number; offset: number }): Promise<{ items: AdminPaymentSummary[]; total: number; summary: AdminPaymentSummaryTotals }>;
  detail(paymentId: string): Promise<AdminPaymentDetail | null>;
  pendingRefunds(page: { limit: number; offset: number }): Promise<{ items: PendingRefund[]; total: number }>;
  /** Pagos cobrados (aprobados o reembolsados) con fecha de transacción en ese día de la zona del negocio. */
  forReconciliation(day: string, timeZone: string, limit: number): Promise<ReconciliationRow[]>;
}
