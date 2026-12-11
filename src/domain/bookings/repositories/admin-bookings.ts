import type { Transaction } from '../../common/unit-of-work.js';
import type { BookingState } from './bookings.js';

/** La reserva bloqueada (`for update`) para una gestión del administrador (BACKEND-3 G6). */
export interface AdminBookingLock {
  bookingId: string;
  code: string;
  householdId: string;
  companyId: string;
  state: BookingState;
  staffId: string | null;
  slotId: string;
  startsAt: Date;
  /** `hora_inicio_real`: el fin real no puede ser anterior. */
  startedAt: Date | null;
  requiresReview: boolean;
  /** Instrucciones del hogar (`reserva.notas`). */
  notes: string | null;
}

/**
 * Cambios de la reserva que hace el administrador (módulo bookings, mandato **LE**, BACKEND-3 G6). Cada `UPDATE` está
 * condicionado al estado de origen: devuelve false si la reserva ya no estaba como se esperaba (otra transición ganó).
 * Ninguno toca los precios congelados (§3.5).
 */
export interface AdminBookingChanges {
  lockForAdmin(bookingId: string, tx: Transaction): Promise<AdminBookingLock | null>;
  /** D-3: cambia el cupo y la hora; solo desde `agendada` o `confirmada`. */
  reschedule(bookingId: string, slotId: string, startsAt: Date, tx: Transaction): Promise<boolean>;
  /** D-3: el personal no puede en el horario nuevo: la reserva queda `confirmada` y sin personal para que la empresa asigne. */
  unassignStaff(bookingId: string, tx: Transaction): Promise<boolean>;
  /** Resolver la revisión con `completar`: solo una reserva viva y marcada; guarda la hora de fin y quita la marca. */
  completeReviewed(bookingId: string, endedAt: Date, tx: Transaction): Promise<boolean>;
  /** Quita la marca de revisión sin tocar el estado (por si la transición no la limpió, M-016). */
  clearReview(bookingId: string, tx: Transaction): Promise<void>;
  /** Instrucciones (`reserva.notas`) mientras la reserva no esté cerrada. */
  setNotes(bookingId: string, notes: string | null, tx: Transaction): Promise<boolean>;
}
