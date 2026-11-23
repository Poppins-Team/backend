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

/** Contrato de bookings para el pago (CP3.4): leer la reserva pagable y sus transiciones por pago (§7.1). */
export type { BookingTransitions as BookingPaymentTransitions, PayableBooking } from '../../domain/bookings/repositories/bookings.js';
