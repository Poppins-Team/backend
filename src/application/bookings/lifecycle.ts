import type { BookingLifecycle } from '../../domain/bookings/repositories/booking-lifecycle.js';
import type { BookingTransitions } from '../../domain/bookings/repositories/bookings.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CancellationSettlement } from '../payments/contract.js';
import type { BookingLifecycleService } from './contract.js';

export interface BookingLifecycleDeps {
  lifecycle: BookingLifecycle;
  bookings: Pick<BookingTransitions, 'cancelFrom'>;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  settlement: CancellationSettlement;
  enqueue: EnqueueEvent;
}

/**
 * Lo que las suspensiones necesitan de las reservas (DEC-04, DEC-05). Todo corre dentro de la transacción de quien llama:
 * si la suspensión falla, ninguna reserva queda cancelada ni marcada.
 */
export function createBookingLifecycleService(deps: BookingLifecycleDeps): BookingLifecycleService {
  return {
    activeOfCompany: (companyId, tx) => deps.lifecycle.activeOfCompany(companyId, tx),

    activeOfStaff: (staffId, tx) => deps.lifecycle.activeOfStaff(staffId, tx),

    async cancelConfirmedOfCompany(companyId, reason, tx: Transaction) {
      const cancelled: { bookingId: string; code: string }[] = [];
      for (const b of (await deps.lifecycle.activeOfCompany(companyId, tx)).filter((x) => x.state === 'confirmada')) {
        const done = await deps.bookings.cancelFrom(b.bookingId, ['confirmada'], reason, tx);
        if (!done) continue;
        await deps.supply.releaseSlot(done.slotId, tx);
        // §7.4: la cancelación no es culpa del hogar → nada retenido, reembolso del 100 %.
        await deps.settlement.settle(b.bookingId, 0, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: b.bookingId, payload: { porSuspension: true } }, tx);
        cancelled.push({ bookingId: b.bookingId, code: b.code });
      }
      return cancelled;
    },

    async flagStaffBookings(staffId, tx: Transaction) {
      const flagged = [];
      for (const b of (await deps.lifecycle.activeOfStaff(staffId, tx)).filter((x) => x.state === 'confirmada')) {
        if (!(await deps.lifecycle.markForReview(b.bookingId, 'personal_forzado', tx))) continue;
        await deps.enqueue({ eventType: 'reserva_requiere_revision', aggregate: 'reserva', aggregateId: b.bookingId, payload: { motivo: 'personal_forzado' } }, tx);
        flagged.push(b);
      }
      return flagged;
    },
  };
}
