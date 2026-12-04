import type { Transaction } from '../../common/unit-of-work.js';
import type { PaymentMethodType } from './payment-methods.js';

/** Resultado de un intento (`interno.intento_pago.resultado`). */
export type AttemptResult = 'pendiente' | 'aprobado' | 'rechazado' | 'sin_respuesta';

export interface PaymentAttempt {
  attemptId: string;
  bookingId: string;
  householdId: string;
  reference: string;
  idempotencyKey: string;
  result: AttemptResult;
  reason: string | null;
  createdAt: Date;
}

export interface PaymentView {
  state: 'pendiente' | 'aprobado' | 'rechazado' | 'reembolsado';
  chargedCents: number;
  methodType: PaymentMethodType;
  transactionDate: Date | null;
  refundedCents: number;
}

/** El cobro de una reserva ante la pasarela, para devolverlo (CP7.2). */
export interface RefundTargets {
  /** Referencia y monto del cobro aprobado (o ya marcado reembolsado) de la reserva; null si nunca se cobró. */
  chargeOf(bookingId: string): Promise<{ reference: string; chargedCents: number } | null>;
}

/** Pagos e intentos (módulo payments, mandato **LE**: `pago` e `interno.intento_pago`). */
export interface Payments {
  countAttempts(bookingId: string, tx?: Transaction): Promise<number>;
  countHouseholdAttemptsSince(householdId: string, since: Date, tx?: Transaction): Promise<number>;
  findAttemptByKey(householdId: string, idempotencyKey: string): Promise<PaymentAttempt | null>;
  findAttemptByReference(reference: string, tx?: Transaction): Promise<PaymentAttempt | null>;
  pendingAttempts(bookingId: string, tx?: Transaction): Promise<PaymentAttempt[]>;
  listAttempts(bookingId: string): Promise<PaymentAttempt[]>;
  insertAttempt(a: { bookingId: string; householdId: string; reference: string; idempotencyKey: string }, tx: Transaction): Promise<void>;
  setAttemptResult(reference: string, result: AttemptResult, reason: string | null, tx: Transaction): Promise<void>;
  /** Crea o reabre el `pago` de la reserva en `pendiente` (uno por reserva, RESERVA–PAGO 1:1). */
  upsertPendingPayment(p: { bookingId: string; amountCents: number; methodType: PaymentMethodType; methodId: string | null; reference: string }, tx: Transaction): Promise<void>;
  approvePayment(bookingId: string, p: { reference: string; transactionDate: Date; commissionCents: number; netCents: number }, tx: Transaction): Promise<void>;
  rejectPayment(bookingId: string, tx: Transaction): Promise<void>;
  countRejectedAttempts(bookingId: string, tx: Transaction): Promise<number>;
  getPayment(bookingId: string): Promise<PaymentView | null>;
  /** `empresa.tasa_comision` de la empresa de la reserva (null si no tiene una propia, D-26). */
  commissionRate(bookingId: string, tx?: Transaction): Promise<number | null>;
  /** Cobro aprobado de la reserva y su subtotal sin ITBIS, base de la comisión (null si no hay pago aprobado). */
  approvedCharge(bookingId: string, tx?: Transaction): Promise<{ chargedCents: number; subtotalCents: number } | null>;
  /** §7.4: deja el pago con la comisión y el neto recalculados y `monto_reembolsado`; `reembolsado` si devuelve el 100 %. */
  settleCancellation(bookingId: string, s: { commissionCents: number; netCents: number; refundCents: number; fullRefund: boolean }, tx: Transaction): Promise<void>;
}
