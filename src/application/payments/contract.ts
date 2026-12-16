import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { OnBehalf } from '../../domain/administration/on-behalf.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { HouseholdPayment } from '../../domain/payments/repositories/payment-history.js';
import type { CardBrand, PaymentMethod, PaymentMethodType } from '../../domain/payments/repositories/payment-methods.js';
import type { AttemptResult, PaymentView } from '../../domain/payments/repositories/payments.js';
import type { AdminPaymentDetail, AdminPaymentFilter, AdminPaymentSummary, AdminPaymentSummaryTotals, PendingRefund } from '../../domain/payments/repositories/admin-payments.js';
import type { Adjustment, AdjustmentFilter, AdjustmentKind } from '../../domain/payments/repositories/adjustments.js';
export type { Adjustment, AdjustmentFilter, AdjustmentKind };
export type { PaymentMethod, PaymentMethodType };
export { CARD_BRANDS, PAYMENT_METHOD_TYPES, type CardBrand } from '../../domain/payments/repositories/payment-methods.js';

export interface NewPaymentMethodInput {
  type: PaymentMethodType;
  /** Token que devolvió la página de tokenización de la pasarela. */
  gatewayToken: string;
  lastDigits: string;
  /** M-010: solo para tarjetas. */
  brand?: CardBrand;
  expiry?: string;
  isDefault?: boolean;
}

/** Métodos de pago del hogar (CP3.2). El token nunca sale en ninguna respuesta; `ultimos_digitos` solo lo ve su dueño. */
export type { HouseholdPayment } from '../../domain/payments/repositories/payment-history.js';

/** CO-3: historial de pagos del hogar. */
export interface PaymentHistoryService {
  list(actor: ActorContext, q: { page?: number; limit?: number }): Promise<{ items: HouseholdPayment[]; page: number; limit: number; total: number }>;
}

/**
 * BACKEND-3 G3: el administrador consulta y borra los métodos de un hogar con `onBehalf` (§3.1). No los crea ni cambia
 * el predeterminado: la tokenización la hace el cliente en su dispositivo (§8).
 */
export interface PaymentMethodService {
  list(actor: ActorContext, onBehalf?: OnBehalf): Promise<PaymentMethod[]>;
  get(actor: ActorContext, paymentMethodId: string, onBehalf?: OnBehalf): Promise<PaymentMethod>;
  add(actor: ActorContext, input: NewPaymentMethodInput): Promise<PaymentMethod>;
  setDefault(actor: ActorContext, paymentMethodId: string): Promise<PaymentMethod>;
  remove(actor: ActorContext, paymentMethodId: string, onBehalf?: OnBehalf): Promise<void>;
}

/** Controles del simulador de pasarela para sus páginas (solo con el simulador activo y fuera de producción). */
export interface GatewaySimulator {
  enabled: boolean;
  /** Página de tokenización: recibe solo los últimos 4 dígitos, nunca el número completo. */
  tokenize(lastDigits: string): Promise<string>;
  /** Página de pago: resuelve el intento como lo haría el hogar y devuelve la notificación firmada que la pasarela enviaría. */
  pay(reference: string, result: 'aprobado' | 'rechazado'): Promise<{ body: string; signature: string }>;
}

export type { AttemptResult, PaymentView } from '../../domain/payments/repositories/payments.js';

export interface StartPaymentInput {
  /** Un método guardado propio, o… */
  paymentMethodId?: string;
  /** …el tipo para pagar con una tarjeta nueva en la página alojada. */
  methodType?: PaymentMethodType;
}

export interface CheckoutSession {
  reference: string;
  payUrl: string;
  expiresAt: Date;
}

export type NotificationOutcome = 'confirmada' | 'rechazado' | 'cancelada' | 'pendiente' | 'ya_procesado' | 'ignorado' | 'aprobado_sin_reserva';

/** Lo que la cancelación necesita de pagos (CP3.5, §7.4). */
export interface CancellationSettlement {
  approvedCharge(bookingId: string, tx?: Transaction): Promise<{ chargedCents: number } | null>;
  /** Retiene `retainedCents`, recalcula comisión y neto sobre lo retenido y encola el reembolso del resto. */
  settle(bookingId: string, retainedCents: number, tx: Transaction): Promise<{ refundCents: number }>;
}

/** Pagar (CP3.4, RF-05, RS-20). La app nunca confirma un pago: solo la notificación firmada + la consulta S2S. */
export interface CheckoutService {
  /** BACKEND-3 G6 (D-2): con `onBehalf` el administrador abre el cobro del hogar, solo con un método que el hogar guardó. */
  start(actor: ActorContext, bookingId: string, input: StartPaymentInput, idempotencyKey: string, onBehalf?: OnBehalf): Promise<CheckoutSession>;
  status(actor: ActorContext, bookingId: string): Promise<{ payment: PaymentView | null; attempts: { reference: string; result: AttemptResult; createdAt: Date }[] }>;
  /** `POST /pagos/notificacion`. Lanza NoAutenticado si la firma no vale. */
  handleNotification(rawBody: string, signature: string | undefined): Promise<{ reference: string; outcome: NotificationOutcome }>;
  /** Para el worker (CP7.2): concilia con la pasarela y cancela las retenciones vencidas (D-35). */
  expireHolds(scope?: { onlyBookingIds?: readonly string[] }): Promise<{ confirmed: number; cancelled: number }>;
}

export type {
  AdminPaymentAttempt, AdminPaymentDetail, AdminPaymentSummary, PaymentState, PendingRefund, SettlementState,
} from '../../domain/payments/repositories/admin-payments.js';

/** Una diferencia entre un pago y lo que responde la pasarela (CP6.3). */
export interface ReconciliationDifference {
  paymentId: string;
  bookingCode: string;
  reference: string | null;
  kind: 'desconocido_en_pasarela' | 'estado_distinto' | 'monto_distinto';
  local: { state: string; chargedCents: number };
  gateway: { result: string; amountCents: number | null } | null;
}

export interface ReconciliationReport {
  day: string;
  reviewed: number;
  matching: number;
  /** true si el día tenía más pagos que el máximo revisado por consulta. */
  truncated: boolean;
  differences: ReconciliationDifference[];
  /** BACKEND-3 G8: los ajustes creados ese día, aparte (no pasan por la pasarela ni cuentan en `reviewed`). */
  adjustments?: Adjustment[];
}

/** BACKEND-3 G8: lo que se le paga a una empresa en una liquidación. */
export interface SettlementCompany {
  companyId: string;
  /** Pagos de la empresa liquidados en esta liquidación. */
  payments: number;
  paymentsNetCents: number;
  chargesCents: number;
  creditsCents: number;
  /** Neto de los pagos − cargos + abonos; puede ser negativo (la empresa queda debiendo). */
  totalCents: number;
}

export interface SettlementResult {
  settled: number;
  /** BACKEND-3 G8: los ajustes pendientes de las empresas de esos pagos, liquidados con ellos. */
  adjustments: Adjustment[];
  companies: SettlementCompany[];
}

/**
 * Pagos para la administración (CP6.3, §6.4): consultar (todos los niveles); reembolsar, liquidar, conciliar y fijar
 * la comisión (superadmin y finanzas). Todo cambio queda en la bitácora; un pago nunca se borra (RN-17).
 */
export interface AdminPaymentsService {
  list(actor: ActorContext, q: AdminPaymentFilter & { page?: number; limit?: number }): Promise<{ items: AdminPaymentSummary[]; page: number; limit: number; total: number; summary: AdminPaymentSummaryTotals }>;
  get(actor: ActorContext, paymentId: string): Promise<AdminPaymentDetail>;
  /** Reembolso parcial o total contra la pasarela; el acumulado nunca supera lo cobrado (409). */
  refund(actor: ActorContext, paymentId: string, input: { amountCents: number; reason: string }): Promise<AdminPaymentDetail>;
  pendingRefunds(actor: ActorContext, q: { page?: number; limit?: number }): Promise<{ items: PendingRefund[]; page: number; limit: number; total: number }>;
  /**
   * Solo pagos aprobados de reservas completadas y por liquidar; si alguno no lo es, 409 y no se liquida ninguno.
   * BACKEND-3 G8: también liquida los ajustes pendientes (sin anular) de las empresas de esos pagos. G9 (consulta 11):
   * `companyIds` suma empresas cuyos ajustes se liquidan aunque no tengan pagos en esta liquidación (404 si no existe).
   */
  settle(actor: ActorContext, paymentIds: readonly string[], companyIds?: readonly string[]): Promise<SettlementResult>;
  reconcile(actor: ActorContext, day: string): Promise<ReconciliationReport>;
  /** Comisión propia de la empresa (porcentaje) o null para volver a la general (D-26). */
  setCommission(actor: ActorContext, companyId: string, rate: number | null): Promise<{ companyId: string; commissionRate: number | null }>;
  /**
   * BE-017: reintentar un reembolso agotado (evento de outbox con estado 'error' y tipo 'reembolso_requerido').
   * Devuelve `{ estado: 'en_cola' }` o lanza 404 (no encontrado) o 409 (no agotado).
   */
  retryRefund(actor: ActorContext, eventId: string, reason: string): Promise<{ state: 'en_cola' }>;
}

export interface NewAdjustmentInput {
  companyId: string;
  /** Si se da, la reserva debe ser de esa empresa. */
  bookingId?: string;
  kind: AdjustmentKind;
  amountCents: number;
}

/**
 * Ajustes de dinero (BACKEND-3 G8, `finance_adjustments`: superadmin y finanzas). Corrigen lo que ya ocurrió sin
 * editarlo (§3.5): un cargo descuenta del neto de la empresa y un abono lo suma, en su siguiente liquidación. El motivo
 * del administrador queda en el ajuste y en la bitácora. Uno no liquidado se anula; uno liquidado no (409).
 */
export interface AdminAdjustmentsService {
  create(actor: ActorContext, input: NewAdjustmentInput, reason: string): Promise<Adjustment>;
  list(actor: ActorContext, q: AdjustmentFilter & { page?: number; limit?: number }): Promise<{ items: Adjustment[]; page: number; limit: number; total: number }>;
  void(actor: ActorContext, adjustmentId: string, reason: string): Promise<Adjustment>;
}

/** Máximo de pagos que revisa una conciliación (cada uno es una consulta a la pasarela). */
export const RECONCILIATION_MAX = 500;
