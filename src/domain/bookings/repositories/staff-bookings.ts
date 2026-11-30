import type { Transaction } from '../../common/unit-of-work.js';
import type { BookingState } from './bookings.js';

/** Una asignación del personal en el listado (CP5.1). */
export interface StaffAssignmentSummary {
  bookingId: string;
  code: string;
  state: BookingState;
  startsAt: Date;
  endsAt: Date;
  categoryName: string;
  companyName: string;
  sector: string;
  /** Hora en que el personal registró su llegada (DC-5); null si aún no llegó. */
  arrivedAt: Date | null;
  /** Hora en que confirmó el inicio de la limpieza (DC-5); null si aún no empieza. */
  startedAt: Date | null;
}

/** Detalle de la asignación: dirección completa e indicaciones de la reserva (RS-18). */
export interface StaffAssignmentDetail extends StaffAssignmentSummary {
  address: { alias: string | null; street: string; sector: string; city: string; latitude: number | null; longitude: number | null };
  rooms: number | null;
  /** Indicaciones que dejó el hogar al agendar. */
  notes: string | null;
  addons: string[];
  assignedAt: Date | null;
  receptionConfirmedAt: Date | null;
  currentEnd: Date | null;
  closingNotes: string | null;
  /** Rutas de las fotos de evidencia en el bucket privado `evidencias` (descifradas). */
  evidencePaths: string[];
}

/** La reserva bloqueada para una acción en campo. */
export interface StaffBookingLock {
  bookingId: string;
  state: BookingState;
  receptionConfirmedAt: Date | null;
  arrivedAt: Date | null;
}

/**
 * Asignaciones y acciones en campo del personal (módulo bookings, mandato **LE**, §7.1). Toda lectura y escritura
 * lleva `id_personal`: el personal solo ve las reservas donde él es el asignado (RS-07). Cada `UPDATE` está
 * condicionado al estado de origen y devuelve false si la reserva ya no estaba como se esperaba.
 */
export interface StaffBookings {
  listForStaff(staffId: string, filter: { state?: BookingState }, page: { limit: number; offset: number }): Promise<{ items: StaffAssignmentSummary[]; total: number }>;
  getForStaff(staffId: string, bookingId: string, tx?: Transaction): Promise<StaffAssignmentDetail | null>;
  /** Bloquea la fila (`for update`). Null si no existe o no es suya. */
  lockForStaff(staffId: string, bookingId: string, tx: Transaction): Promise<StaffBookingLock | null>;
  /** CO-2: true si el personal tiene una reserva `en_camino` o `en_ejecucion` (no puede cambiar su disponibilidad). */
  hasActiveWork(staffId: string, tx?: Transaction): Promise<boolean>;
  /** `confirmada` sin recepción → guarda `fecha_confirmacion_recepcion`. */
  confirmReception(bookingId: string, staffId: string, tx: Transaction): Promise<boolean>;
  /** `confirmada` con la recepción confirmada → `en_camino`. */
  startTrip(bookingId: string, staffId: string, tx: Transaction): Promise<boolean>;
  /** `en_camino` sin llegada → guarda `hora_llegada_real`; la reserva sigue `en_camino` (DC-5). */
  registerArrival(bookingId: string, staffId: string, tx: Transaction): Promise<boolean>;
  /** `en_camino` con la llegada registrada → `en_ejecucion` con `hora_inicio_real` (DC-5). */
  startCleaning(bookingId: string, staffId: string, tx: Transaction): Promise<boolean>;
  /** `en_ejecucion` → `completada` con `hora_fin_real`, `notas_cierre` y las evidencias (rutas cifradas, RS-15). */
  complete(bookingId: string, staffId: string, input: { closingNotes: string | null; evidencePaths: readonly string[] }, tx: Transaction): Promise<boolean>;
}
