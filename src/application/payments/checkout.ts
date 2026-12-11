import { randomUUID } from 'node:crypto';
import { ownerOf } from '../../domain/administration/on-behalf.js';
import type { SettingsProvider } from '../administration/contract.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { PaymentGateway } from '../../domain/payments/payment-gateway.js';
import type { PaymentMethods } from '../../domain/payments/repositories/payment-methods.js';
import type { Payments } from '../../domain/payments/repositories/payments.js';
import type { Clock } from '../../shared/clock.js';
import { Conflict, isAppError, RateLimitExceeded, NotFound } from '../../shared/errors.js';
import { commissionOf } from '../../shared/money.js';
import type { EnqueueEvent } from '../audit/contract.js';
import { HOLD_MINUTES, type BookingPaymentTransitions } from '../bookings/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CheckoutService, NotificationOutcome } from './contract.js';

/** D-25: máximo 3 intentos por reserva y 5 por cuenta en la última hora. */
export const MAX_ATTEMPTS_PER_BOOKING = 3;
export const MAX_ATTEMPTS_PER_HOUR = 5;
export const MAX_REJECTIONS = 3;

export interface CheckoutDeps {
  payments: Payments;
  methods: Pick<PaymentMethods, 'gatewayToken'>;
  bookings: BookingPaymentTransitions;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  enqueue: EnqueueEvent;
  gateway: PaymentGateway;
  unitOfWork: UnitOfWork;
  clock: Clock;
  /** D-26: la comisión por defecto (porcentaje) sale de los parámetros generales si la empresa no tiene una propia. */
  settings: SettingsProvider;
  newReference?: () => string;
}

/**
 * Pagar (CP3.4, RF-05, RS-20, D-25). La reserva solo se confirma por la notificación firmada de la pasarela seguida
 * de una consulta de servidor a servidor; lo que diga la app no cuenta. Todo cambio de estado va en una transacción
 * con la fila de la reserva bloqueada, así una notificación repetida o simultánea no procesa dos veces.
 */
export function createCheckoutService(deps: CheckoutDeps): CheckoutService {
  const newReference = deps.newReference ?? (() => `PAY-${randomUUID()}`);
  const holdEnd = (createdAt: Date) => new Date(createdAt.getTime() + HOLD_MINUTES * 60_000);
  const notFound = () => new NotFound('Reserva no encontrada', 'booking_not_found');

  /** Aplica el resultado verdadero (el de la consulta S2S) a un intento. Idempotente por referencia. */
  async function applyResult(reference: string, result: 'aprobado' | 'rechazado' | 'pendiente', date: Date | null): Promise<NotificationOutcome> {
    if (result === 'pendiente') return 'pendiente';
    return deps.unitOfWork.run(async (tx) => {
      const attempt = await deps.payments.findAttemptByReference(reference, tx);
      if (!attempt) return 'ignorado';
      if (attempt.result === 'aprobado' || attempt.result === 'rechazado') return 'ya_procesado';
      const booking = await deps.bookings.payable(attempt.bookingId, tx);
      if (!booking) return 'ignorado';

      if (result === 'aprobado') {
        await deps.payments.setAttemptResult(reference, 'aprobado', null, tx);
        const rate = (await deps.payments.commissionRate(booking.bookingId, tx)) ?? (await deps.settings.current()).defaultCommission;
        const commissionCents = commissionOf(booking.totalCents, booking.totalCents, booking.subtotalCents, rate);
        await deps.payments.approvePayment(booking.bookingId, {
          reference, transactionDate: date ?? deps.clock.now(), commissionCents, netCents: booking.totalCents - commissionCents,
        }, tx);
        if (await deps.bookings.confirmPaid(booking.bookingId, tx)) {
          await deps.enqueue({ eventType: 'reserva_confirmada', aggregate: 'reserva', aggregateId: booking.bookingId }, tx);
          await deps.enqueue({ eventType: 'pago_procesado', aggregate: 'reserva', aggregateId: booking.bookingId }, tx);
          return 'confirmada';
        }
        // Cobro aprobado de una reserva que ya no estaba agendada (por ejemplo, venció): finanzas lo reembolsa (CP6.3).
        await deps.enqueue({ eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: booking.bookingId }, tx);
        return 'aprobado_sin_reserva';
      }

      await deps.payments.setAttemptResult(reference, 'rechazado', null, tx);
      await deps.payments.rejectPayment(booking.bookingId, tx);
      // D-25: al tercer rechazo la reserva se cancela y el cupo se libera.
      if ((await deps.payments.countRejectedAttempts(booking.bookingId, tx)) >= MAX_REJECTIONS) {
        const cancelled = await deps.bookings.cancelUnpaid(booking.bookingId, 'pago_no_aprobado', tx);
        if (cancelled) {
          await deps.supply.releaseSlot(cancelled.slotId, tx);
          await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: booking.bookingId }, tx);
          return 'cancelada';
        }
      }
      return 'rechazado';
    });
  }

  async function openSession(reference: string, amountCents: number, code: string, token: string | undefined, createdAt: Date) {
    try {
      const session = await deps.gateway.createSession({
        reference: reference, amount: amountCents, currency: 'DOP', description: `Reserva ${code}`, ...(token ? { methodToken: token } : {}),
      });
      const end = holdEnd(createdAt);
      return { reference, payUrl: session.pageUrl, expiresAt: session.expiresAt < end ? session.expiresAt : end };
    } catch (e) {
      // La pasarela no contestó: el intento queda sin respuesta y la expiración lo concilia después.
      if (isAppError(e) && e.httpStatus === 503) {
        await deps.unitOfWork.run((tx) => deps.payments.setAttemptResult(reference, 'sin_respuesta', 'pasarela_no_disponible', tx));
      }
      throw e;
    }
  }

  return {
    async start(actor, bookingId, input, key, onBehalf) {
      // BACKEND-3 G6 (D-2): el administrador cobra a nombre del hogar y solo con un método que el hogar guardó.
      const householdId = ownerOf(actor, onBehalf);
      if (onBehalf && !input.paymentMethodId) throw new Conflict('Indique un método de pago guardado del hogar', 'payment_method_required');
      // Reenvío con la misma clave: la misma referencia y la misma sesión (la pasarela es idempotente por referencia).
      const previous = await deps.payments.findAttemptByKey(householdId, key);
      if (previous) {
        if (previous.bookingId !== bookingId) throw new Conflict('La Idempotency-Key ya se usó con otra reserva', 'idempotency_mismatch');
        const booking = await deps.bookings.payable(bookingId);
        if (!booking) throw notFound();
        const method = input.paymentMethodId ? await deps.methods.gatewayToken(householdId, input.paymentMethodId) : null;
        return openSession(previous.reference, booking.totalCents, booking.code, method?.token, booking.createdAt);
      }

      const method = input.paymentMethodId ? await deps.methods.gatewayToken(householdId, input.paymentMethodId) : null;
      if (input.paymentMethodId && !method) throw new NotFound('Método de pago no encontrado', 'payment_method_not_found');
      const methodType = method?.type ?? input.methodType;
      if (!methodType) throw new Conflict('Indique un método de pago', 'payment_method_required');

      const reference = newReference();
      const booking = await deps.unitOfWork.run(async (tx) => {
        const b = await deps.bookings.payable(bookingId, tx);
        if (!b || b.householdId !== householdId) throw notFound();
        if (b.state !== 'agendada') throw new Conflict('La reserva no está pendiente de pago', 'booking_not_payable');
        if (holdEnd(b.createdAt).getTime() <= deps.clock.now().getTime()) {
          throw new Conflict('Venció el tiempo para pagar esta reserva', 'hold_expired');
        }
        // D-25: los límites se cuentan con la reserva bloqueada y sin llamar a la pasarela.
        if ((await deps.payments.countAttempts(bookingId, tx)) >= MAX_ATTEMPTS_PER_BOOKING) {
          throw new RateLimitExceeded('Se alcanzó el máximo de intentos de pago para esta reserva', 'booking_attempts_exceeded');
        }
        const since = new Date(deps.clock.now().getTime() - 3_600_000);
        if ((await deps.payments.countHouseholdAttemptsSince(householdId, since, tx)) >= MAX_ATTEMPTS_PER_HOUR) {
          throw new RateLimitExceeded('Demasiados intentos de pago en la última hora', 'account_attempts_exceeded');
        }
        await deps.payments.insertAttempt({ bookingId, householdId, reference, idempotencyKey: key }, tx);
        await deps.payments.upsertPendingPayment({
          bookingId, amountCents: b.totalCents, methodType, methodId: input.paymentMethodId ?? null, reference,
        }, tx);
        return b;
      });
      return openSession(reference, booking.totalCents, booking.code, method?.token, booking.createdAt);
    },

    async status(actor, bookingId) {
      const booking = await deps.bookings.payable(bookingId);
      if (!booking || booking.householdId !== actor.profileId) throw notFound();
      const [payment, attempts] = await Promise.all([deps.payments.getPayment(bookingId), deps.payments.listAttempts(bookingId)]);
      return { payment, attempts: attempts.map((a) => ({ reference: a.reference, result: a.result, createdAt: a.createdAt })) };
    },

    async handleNotification(rawBody, signature) {
      const notified = deps.gateway.verifyNotification(rawBody, signature);
      // Nunca se confía en el contenido de la notificación: manda la consulta de servidor a servidor.
      const truth = await deps.gateway.query(notified.reference);
      return { reference: notified.reference, outcome: await applyResult(notified.reference, truth.result, truth.date) };
    },

    async expireHolds(scope) {
      let confirmed = 0;
      let cancelled = 0;
      const before = new Date(deps.clock.now().getTime() - HOLD_MINUTES * 60_000);
      for (const { bookingId } of await deps.bookings.expiredHolds(before, 100, scope?.onlyBookingIds)) {
        // Antes de cancelar se pregunta a la pasarela por los intentos que no tienen resultado.
        let approved = false;
        for (const attempt of await deps.payments.pendingAttempts(bookingId)) {
          try {
            const truth = await deps.gateway.query(attempt.reference);
            const outcome = await applyResult(attempt.reference, truth.result, truth.date);
            if (outcome === 'confirmada') { approved = true; break; }
          } catch (e) {
            if (!isAppError(e)) throw e; // pasarela sin respuesta o referencia desconocida: se cancela igual
          }
        }
        if (approved) { confirmed++; continue; }
        const done = await deps.unitOfWork.run(async (tx) => {
          const result = await deps.bookings.cancelUnpaid(bookingId, 'retencion_vencida', tx);
          if (!result) return false;
          await deps.supply.releaseSlot(result.slotId, tx);
          for (const attempt of await deps.payments.pendingAttempts(bookingId, tx)) {
            await deps.payments.setAttemptResult(attempt.reference, 'sin_respuesta', 'retencion_vencida', tx);
          }
          await deps.payments.rejectPayment(bookingId, tx);
          await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId }, tx);
          return true;
        });
        if (done) cancelled++;
      }
      return { confirmed, cancelled };
    },
  };
}
