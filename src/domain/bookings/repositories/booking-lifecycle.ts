import type { Transaction } from '../../common/unit-of-work.js';
import type { BookingState } from './bookings.js';

/** Por qué una reserva quedó marcada para revisión (`reserva.motivo_revision`, M-016). Son datos guardados. */
export const REVIEW_REASONS = ['sin_personal_24h', 'sin_recepcion_12h', 'sin_salida_30min', 'excede_duracion', 'personal_forzado'] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

/** Estados en los que una reserva sigue "viva" para la empresa y el personal (§7.1). */
export const ACTIVE_BOOKING_STATES = ['confirmada', 'en_camino', 'en_ejecucion'] as const satisfies readonly BookingState[];

export interface ActiveBooking {
  bookingId: string;
  code: string;
  state: BookingState;
  startsAt: Date;
  createdAt: Date;
  staffId: string | null;
}

/** Una reserva viva sin marca de revisión, con lo que hace falta para decidir si está atrasada (E-04). */
export interface ReviewCandidate extends ActiveBooking {
  receptionConfirmedAt: Date | null;
  /** `servicio_empresa.duracion_estimada` de su empresa y categoría; null si la empresa ya no la ofrece. */
  estimatedMinutes: number | null;
}

/**
 * Ciclo de vida de las reservas vivas (módulo bookings, mandato **LE**, ORDEN-CC-BACKEND-2 B4): las que impiden suspender a
 * una empresa o a su personal, y la marca `requiere_revision` que nunca cambia el estado (DEC-06).
 */
export interface BookingLifecycle {
  /** `confirmada`, `en_camino` y `en_ejecucion` de la empresa, bloqueadas (`for update`). Primero las más próximas. */
  activeOfCompany(companyId: string, tx: Transaction): Promise<ActiveBooking[]>;
  /** Lo mismo para las asignadas a ese personal. */
  activeOfStaff(staffId: string, tx?: Transaction): Promise<ActiveBooking[]>;
  /** Reservas vivas sin marca cuya hora de servicio es anterior a `startingBefore`, las más antiguas primero. */
  reviewCandidates(startingBefore: Date, limit: number): Promise<ReviewCandidate[]>;
  /**
   * Marca la reserva si sigue viva y sin marca; false si otra transición ganó o ya estaba marcada (una sola marca por
   * reserva). No toca su estado.
   */
  markForReview(bookingId: string, reason: ReviewReason, tx: Transaction): Promise<boolean>;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
/** Si la empresa ya no ofrece la categoría, se supone una limpieza de 2 horas para el caso de la duración excedida. */
export const DEFAULT_ESTIMATED_MINUTES = 120;

/**
 * Los cuatro casos de reservas atrasadas (E-04, DEC-06), en orden de gravedad para una `confirmada`:
 *  - `sin_salida_30min`: pasaron 30 minutos de la hora del servicio y nadie salió (sigue `confirmada`);
 *  - `sin_recepcion_12h`: a 12 horas del servicio, el personal asignado no confirmó la recepción;
 *  - `sin_personal_24h`: a 24 horas del servicio, sigue sin personal;
 *  - `excede_duracion`: `en_camino` o `en_ejecucion` más allá de la duración estimada más 3 horas.
 * Pura: recibe la hora, no la lee.
 */
export function overdueReason(b: Pick<ReviewCandidate, 'state' | 'startsAt' | 'staffId' | 'receptionConfirmedAt' | 'estimatedMinutes'>, now: Date): ReviewReason | null {
  const start = b.startsAt.getTime();
  const t = now.getTime();
  if (b.state === 'confirmada') {
    if (t >= start + 30 * MINUTE_MS) return 'sin_salida_30min';
    if (b.staffId !== null && b.receptionConfirmedAt === null && t >= start - 12 * HOUR_MS) return 'sin_recepcion_12h';
    if (b.staffId === null && t >= start - 24 * HOUR_MS) return 'sin_personal_24h';
    return null;
  }
  if (b.state === 'en_camino' || b.state === 'en_ejecucion') {
    return t > start + (b.estimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES) * MINUTE_MS + 3 * HOUR_MS ? 'excede_duracion' : null;
  }
  return null;
}

/** Hasta cuándo hay que mirar hacia adelante: el caso más temprano es el de 24 horas antes del servicio. */
export const REVIEW_LOOKAHEAD_MS = 24 * HOUR_MS;
