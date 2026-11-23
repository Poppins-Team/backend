import type { BookingDetail, BookingState, BookingSummary } from '../../domain/bookings/repositories/bookings.js';
import type { ActorContext } from '../../domain/identity/actor.js';
export type { BookingDetail, BookingState, BookingSummary };
export { BOOKING_STATES } from '../../domain/bookings/repositories/bookings.js';

export interface BookingInput {
  companyId: string;
  categoryId: string;
  slotId: string;
  addressId: string;
  addonIds: readonly string[];
  rooms?: number;
  notes?: string;
}

export interface BookingResult {
  booking: BookingDetail;
  /** D-35: la reserva agendada se retiene 25 minutos para pagar. null si ya no está agendada. */
  expiresAt: Date | null;
  /** true si la respuesta es la de una petición anterior con la misma `Idempotency-Key`. */
  replayed: boolean;
}

/** Agendar y consultar reservas del hogar (CP3.3, RF-04). */
export interface BookingService {
  book(actor: ActorContext, input: BookingInput, idempotencyKey: string): Promise<BookingResult>;
  list(actor: ActorContext, filter: { state?: BookingState; page?: number; limit?: number }): Promise<{ items: BookingSummary[]; page: number; limit: number; total: number }>;
  get(actor: ActorContext, bookingId: string): Promise<{ booking: BookingDetail; expiresAt: Date | null }>;
}

/** Ventana de retención para pagar una reserva agendada (D-35). */
export const HOLD_MINUTES = 25;

/** Vista previa o resultado de una cancelación del hogar (§7.4). Con `allowed: false` los montos van en 0. */
export interface CancellationView {
  state: BookingState;
  allowed: boolean;
  percent: number;
  chargedCents: number;
  retainedCents: number;
  refundCents: number;
}

/** Cancelación por el hogar (CP3.5, D-28, §7.1). */
export interface BookingCancellationService {
  preview(actor: ActorContext, bookingId: string): Promise<CancellationView>;
  cancel(actor: ActorContext, bookingId: string, input: { reason: string; acceptedRetainedCents: number }): Promise<CancellationView>;
}

/** Contrato de bookings para la empresa (CP4.4): asignar, reasignar y cancelar por falta de personal (§7.1, D-29). */
export type { CompanyBookingLock, CompanyBookingTransitions } from '../../domain/bookings/repositories/company-bookings.js';

/** Contrato de bookings para el pago (CP3.4): leer la reserva pagable y sus transiciones por pago (§7.1). */
export type { BookingTransitions as BookingPaymentTransitions, PayableBooking } from '../../domain/bookings/repositories/bookings.js';
