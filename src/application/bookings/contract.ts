import type { BookingDetail, BookingState, BookingSummary } from '../../domain/bookings/repositories/bookings.js';
import type { AdminBookingDetail, AdminBookingSummary } from '../../domain/bookings/repositories/admin-booking-queries.js';
import type { StaffAssignmentDetail, StaffAssignmentSummary, StaffBookings } from '../../domain/bookings/repositories/staff-bookings.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Incident, IncidentState, IncidentType } from '../support/contract.js';
export type { BookingDetail, BookingState, BookingSummary, StaffAssignmentSummary };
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

/** Asignación del personal con las URL firmadas de sus evidencias; la calle solo mientras la reserva siga viva (RS-18). */
export interface StaffAssignmentView extends Omit<StaffAssignmentDetail, 'evidencePaths' | 'address'> {
  address: { alias: string | null; street: string | null; sector: string; city: string | null; latitude: number | null; longitude: number | null };
  evidenceUrls: string[];
}

/** Lo que reporta el personal en campo. */
export interface IncidentInput {
  type: IncidentType;
  description: string | null;
}

/**
 * Asignaciones y operación en campo del personal (CP5.1, RF-11, §7.1). No existe aceptar ni rechazar: el personal
 * solo confirma la recepción. Ninguna acción recibe coordenadas (RN-13).
 */
export interface FieldOperationsService {
  list(actor: ActorContext, filter: { state?: BookingState; page?: number; limit?: number }): Promise<{ items: StaffAssignmentSummary[]; page: number; limit: number; total: number }>;
  get(actor: ActorContext, bookingId: string): Promise<StaffAssignmentView>;
  confirmReception(actor: ActorContext, bookingId: string): Promise<StaffAssignmentView>;
  startTrip(actor: ActorContext, bookingId: string, etaMinutes: number): Promise<StaffAssignmentView>;
  /** DC-5: guarda la hora de llegada; la reserva sigue `en_camino`. */
  registerArrival(actor: ActorContext, bookingId: string): Promise<StaffAssignmentView>;
  /** DC-5: confirma el inicio de la limpieza (exige la llegada) y pasa la reserva a `en_ejecucion`. */
  startCleaning(actor: ActorContext, bookingId: string): Promise<StaffAssignmentView>;
  /** 1 a 4 fotos (JPG o PNG, sin EXIF) y notas de cierre opcionales. */
  complete(actor: ActorContext, bookingId: string, input: { closingNotes: string | null; photos: readonly Buffer[] }): Promise<StaffAssignmentView>;
  reportIncident(actor: ActorContext, bookingId: string, input: IncidentInput): Promise<Incident>;
  listIncidents(actor: ActorContext, filter: { state?: IncidentState; page?: number; limit?: number }): Promise<{ items: Incident[]; page: number; limit: number; total: number }>;
}

/**
 * Cancelación por intervención de soporte u operaciones (CP6.4, §7.1): desde `confirmada` o `en_camino`, libera el
 * cupo y reembolsa el 100 % (§7.4). Queda en la bitácora.
 */
export interface AdminBookingService {
  cancel(actor: ActorContext, bookingId: string, reason: string): Promise<{ bookingId: string; state: BookingState; refundCents: number }>;
}

/** CO-4: detalle para el administrador; la calle y la ciudad solo para superadmin, operaciones y soporte (RS-18). */
export interface AdminBookingView extends Omit<AdminBookingDetail, 'address'> {
  address: { alias: string | null; street: string | null; sector: string; city: string | null; latitude: number | null; longitude: number | null };
}

/** CO-4: consulta de reservas del administrador (todos los niveles); el detalle queda en la bitácora. */
export interface AdminBookingQueryService {
  list(actor: ActorContext, q: { state?: BookingState; companyId?: string; from?: Date; to?: Date; code?: string; page?: number; limit?: number }):
    Promise<{ items: AdminBookingSummary[]; page: number; limit: number; total: number }>;
  get(actor: ActorContext, bookingId: string): Promise<AdminBookingView>;
}

/** CO-2: lo que el equipo de la empresa necesita saber del trabajo en curso del personal. */
export type StaffWorkload = Pick<StaffBookings, 'hasActiveWork'>;

/** Fotos de evidencia por cierre (CP5.1). */
export const MIN_EVIDENCE_PHOTOS = 1;
/** DC-4 (OC-1): máximo 4, para coincidir con la app (antes 5). */
export const MAX_EVIDENCE_PHOTOS = 4;

/** Contrato de bookings para la empresa (CP4.4): asignar, reasignar y cancelar por falta de personal (§7.1, D-29). */
export type { CompanyBookingLock, CompanyBookingTransitions } from '../../domain/bookings/repositories/company-bookings.js';

/** Contrato de bookings para el pago (CP3.4): leer la reserva pagable y sus transiciones por pago (§7.1). */
export type { BookingTransitions as BookingPaymentTransitions, PayableBooking } from '../../domain/bookings/repositories/bookings.js';
