import type { Transaction } from '../../common/unit-of-work.js';
import type { BookingState } from './bookings.js';

/** La reserva bloqueada para una operación de la empresa (CP4.4). */
export interface CompanyBookingLock {
  bookingId: string;
  state: BookingState;
  staffId: string | null;
  receptionConfirmedAt: Date | null;
  slotId: string;
  /** Cuándo se creó la reserva: con la política `mantener`, la empresa suspendida opera solo las anteriores a su suspensión (DEC-04). */
  createdAt: Date;
}

/**
 * Transiciones de la reserva que hace la empresa (módulo bookings, mandato **LE**). Cada `UPDATE` está condicionado
 * al estado de origen (§7.1): devuelve false/null si la reserva ya no estaba como se esperaba.
 */
export interface CompanyBookingTransitions {
  /** Bloquea la fila (`for update`). Null si no existe o es de otra empresa. */
  lockForCompany(companyId: string, bookingId: string, tx: Transaction): Promise<CompanyBookingLock | null>;
  /**
   * Primera asignación: solo `confirmada` y sin personal. Guarda `id_responsable` y `fecha_asignacion`. `managerId` null:
   * asignó un administrador (BACKEND-3 G6); quién fue queda en la bitácora.
   */
  assignStaff(bookingId: string, staffId: string, managerId: string | null, tx: Transaction): Promise<boolean>;
  /** DEC-03: solo `confirmada` y con personal (haya confirmado la recepción o no); borra `fecha_confirmacion_recepcion`. */
  reassignStaff(bookingId: string, staffId: string, managerId: string | null, tx: Transaction): Promise<boolean>;
  /** Cancelación por falta de personal: solo desde `confirmada`; guarda el responsable y el motivo. */
  cancelByCompany(bookingId: string, managerId: string, reason: string, tx: Transaction): Promise<{ slotId: string } | null>;
}
