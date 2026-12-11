import type { BookingDetail, BookingState, BookingSummary } from '../../domain/bookings/repositories/bookings.js';
import type { AdminBookingDetail, AdminBookingFilter, AdminBookingSummary } from '../../domain/bookings/repositories/admin-booking-queries.js';
import type { StaffAssignmentDetail, StaffAssignmentSummary, StaffBookings } from '../../domain/bookings/repositories/staff-bookings.js';
import type { ActiveBooking } from '../../domain/bookings/repositories/booking-lifecycle.js';
import type { OnBehalf } from '../../domain/administration/on-behalf.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { AdminIncident, Incident, IncidentState, IncidentType } from '../support/contract.js';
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
  /**
   * BACKEND-3 G6 (D-2): el administrador agenda con el mismo caso de uso, con `onBehalf` (el hogar y el motivo): la reserva
   * queda con `creado_por_administrador` y la bitácora en la misma transacción.
   */
  book(actor: ActorContext, input: BookingInput, idempotencyKey: string, onBehalf?: OnBehalf & { ticketId?: string }): Promise<BookingResult>;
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

/** BACKEND-3 G7: incidencias que registra el administrador a nombre del personal de una reserva. */
export interface AdminIncidentService {
  create(actor: ActorContext, input: { bookingId: string } & IncidentInput, reason: string): Promise<AdminIncident>;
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
  /** Con `onBehalf` (BACKEND-3 G7, solo un administrador): a nombre de ese personal, que debe ser el de la reserva. */
  reportIncident(actor: ActorContext, bookingId: string, input: IncidentInput, onBehalf?: OnBehalf): Promise<Incident>;
  listIncidents(actor: ActorContext, filter: { state?: IncidentState; page?: number; limit?: number }): Promise<{ items: Incident[]; page: number; limit: number; total: number }>;
}

/**
 * Cancelación por intervención de soporte u operaciones (CP6.4, §7.1): desde `confirmada` o `en_camino`, libera el
 * cupo y reembolsa el 100 % (§7.4). Queda en la bitácora.
 */
export interface AdminBookingService {
  cancel(actor: ActorContext, bookingId: string, reason: string): Promise<{ bookingId: string; state: BookingState; refundCents: number }>;
  /**
   * D-2: agenda a nombre del hogar con el caso de uso del hogar (retención, precios congelados) y abre el cobro con un
   * método que el hogar ya guardó. Exige el ticket de la solicitud, abierto por ese hogar.
   */
  create(actor: ActorContext, input: AdminBookingInput, reason: string, idempotencyKey: string): Promise<{ booking: AdminBookingView; payment: AdminPaymentSession }>;
  /** Personal sugerido (mismas reglas que la empresa); vacío si la reserva no está `confirmada`. */
  suggestedStaff(actor: ActorContext, bookingId: string): Promise<{ staffId: string; firstNames: string; lastNames: string }[]>;
  /** Asignar o reasignar con el caso de uso de la empresa (mismas validaciones), a nombre de la empresa de la reserva. */
  assign(actor: ActorContext, bookingId: string, staffId: string, reason: string): Promise<AdminBookingView>;
  reassign(actor: ActorContext, bookingId: string, staffId: string, reason: string): Promise<AdminBookingView>;
  /** D-3: solo `agendada` o `confirmada`, con el ticket del hogar o de la empresa de la reserva; el precio no cambia. */
  reschedule(actor: ActorContext, bookingId: string, input: { slotId: string; ticketId: string }, reason: string): Promise<AdminBookingView & { staffUnassigned: boolean }>;
  /** Solo con `requiere_revision`: completar con la hora de fin, o cancelar con un reembolso total o parcial. Quita la marca. */
  resolveReview(actor: ActorContext, bookingId: string, input: ReviewResolution, reason: string): Promise<AdminBookingView & { refundCents: number }>;
  /** Instrucciones del hogar (`reserva.notas`) mientras la reserva no esté cerrada. */
  update(actor: ActorContext, bookingId: string, changes: { instructions: string | null }, reason: string): Promise<AdminBookingView>;
}

/** D-2: lo que manda el administrador para agendar a nombre de un hogar (la empresa sale del cupo). */
export interface AdminBookingInput {
  householdId: string;
  addressId: string;
  slotId: string;
  categoryId: string;
  addonIds: readonly string[];
  rooms?: number;
  notes?: string;
  paymentMethodId: string;
  ticketId: string;
}

/** La sesión de cobro abierta con el método guardado: la confirma la notificación firmada de la pasarela, como siempre. */
export interface AdminPaymentSession {
  reference: string;
  payUrl: string;
  expiresAt: Date;
}

export type ReviewResolution =
  | { action: 'completar'; endedAt: Date }
  | { action: 'cancelar'; refundCents: number };

/** CO-4: detalle para el administrador; la calle y la ciudad solo para superadmin, operaciones y soporte (RS-18). */
export interface AdminBookingView extends Omit<AdminBookingDetail, 'address'> {
  address: { alias: string | null; street: string | null; sector: string; city: string | null; latitude: number | null; longitude: number | null };
}

/** CO-4: consulta de reservas del administrador (todos los niveles); el detalle queda en la bitácora. */
export interface AdminBookingQueryService {
  list(actor: ActorContext, q: AdminBookingFilter & { page?: number; limit?: number }):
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

/** B4 (DEC-04, DEC-05, DEC-06): reservas vivas de una empresa o de un personal, y su marca de revisión. */
export type { ActiveBooking, ReviewReason } from '../../domain/bookings/repositories/booking-lifecycle.js';
export { REVIEW_REASONS } from '../../domain/bookings/repositories/booking-lifecycle.js';

export interface BookingLifecycleService {
  /** `confirmada`, `en_camino` y `en_ejecucion` de la empresa, bloqueadas hasta el fin de la transacción. */
  activeOfCompany(companyId: string, tx: Transaction): Promise<ActiveBooking[]>;
  /** Política `cancelar`: cancela las `confirmada` de la empresa con reembolso total (la misma vía que la intervención) y avisa a cada hogar. */
  cancelConfirmedOfCompany(companyId: string, reason: string, tx: Transaction): Promise<{ bookingId: string; code: string }[]>;
  activeOfStaff(staffId: string, tx?: Transaction): Promise<ActiveBooking[]>;
  /** `forzar` del administrador: las `confirmada` del personal quedan con `requiere_revision` (`personal_forzado`) y se avisa. */
  flagStaffBookings(staffId: string, tx: Transaction): Promise<ActiveBooking[]>;
}

/** Tarea del worker (DEC-06): marca las reservas atrasadas sin cambiar su estado. */
export interface OverdueBookingsReview {
  run(): Promise<{ reviewed: number; marked: number }>;
}
