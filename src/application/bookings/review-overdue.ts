import {
  overdueReason, REVIEW_LOOKAHEAD_MS, type BookingLifecycle,
} from '../../domain/bookings/repositories/booking-lifecycle.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { Clock } from '../../shared/clock.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { OverdueBookingsReview } from './contract.js';

export interface OverdueBookingsDeps {
  lifecycle: BookingLifecycle;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  clock: Clock;
  /** Reservas que se revisan por vuelta. */
  batchSize?: number;
}

/**
 * `reviewOverdueBookings` (DEC-06, E-04): marca las reservas atrasadas con `requiere_revision` y avisa al responsable y a
 * operaciones. Nunca cambia el estado de la reserva y marca una sola vez: la marca se limpia sola cuando la reserva
 * avanza (disparador de M-016) y, si vuelve a atrasarse, se vuelve a marcar.
 */
export function createOverdueBookingsReview(deps: OverdueBookingsDeps): OverdueBookingsReview {
  const batchSize = deps.batchSize ?? 200;
  return {
    async run() {
      const now = deps.clock.now();
      const candidates = await deps.lifecycle.reviewCandidates(new Date(now.getTime() + REVIEW_LOOKAHEAD_MS), batchSize);
      let marked = 0;
      for (const b of candidates) {
        const reason = overdueReason(b, now);
        if (!reason) continue;
        await deps.unitOfWork.run(async (tx) => {
          if (!(await deps.lifecycle.markForReview(b.bookingId, reason, tx))) return;
          await deps.enqueue({ eventType: 'reserva_requiere_revision', aggregate: 'reserva', aggregateId: b.bookingId, payload: { motivo: reason } }, tx);
          marked += 1;
        });
      }
      return { reviewed: candidates.length, marked };
    },
  };
}
