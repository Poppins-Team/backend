import type { SettingsProvider } from '../administration/contract.js';
import { cancellationPreview, type CancellationPenalties, type CancellationPreview } from '../../domain/bookings/cancellation-policy.js';
import type { BookingTransitions } from '../../domain/bookings/repositories/bookings.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CancellationSettlement } from '../payments/contract.js';
import type { BookingCancellationService, CancellationView } from './contract.js';

export interface BookingCancellationDeps {
  bookings: Pick<BookingTransitions, 'payable' | 'cancelFrom'>;
  settlement: CancellationSettlement;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  /** DC-3: las penalidades salen de los parámetros generales. */
  settings: SettingsProvider;
}

const penaltiesOf = async (settings: SettingsProvider): Promise<CancellationPenalties> => {
  const s = await settings.current();
  return { confirmedPercent: s.confirmedCancellationPenalty, onTheWayPercent: s.enRouteCancellationPenalty };
};

/** Estados desde los que el hogar puede cancelar (§7.1). */
const CANCELLABLE = ['agendada', 'confirmada', 'en_camino'] as const;
const PAID = new Set(['confirmada', 'en_camino']);

const toView = (p: CancellationPreview): CancellationView => (p.allowed
  ? { state: p.state, allowed: true, percent: p.percent, chargedCents: p.chargedCents, retainedCents: p.retainedCents, refundCents: p.refundCents }
  : { state: p.state, allowed: false, percent: 0, chargedCents: 0, retainedCents: 0, refundCents: 0 });

/**
 * Cancelación por el hogar (CP3.5, D-28). La penalidad se recalcula con la reserva bloqueada: si el hogar aceptó otro
 * monto (por ejemplo, el personal arrancó mientras decidía), 409 con la vista previa nueva y nada cambia.
 */
export function createBookingCancellationService(deps: BookingCancellationDeps): BookingCancellationService {
  const notFound = () => new NotFound('Reserva no encontrada', 'booking_not_found');

  return {
    async preview(actor, bookingId) {
      const b = await deps.bookings.payable(bookingId);
      if (!b || b.householdId !== actor.profileId) throw notFound();
      const charge = PAID.has(b.state) ? await deps.settlement.approvedCharge(bookingId) : null;
      return toView(cancellationPreview(b.state, charge?.chargedCents ?? null, await penaltiesOf(deps.settings)));
    },

    async cancel(actor, bookingId, input) {
      return deps.unitOfWork.run(async (tx) => {
        const b = await deps.bookings.payable(bookingId, tx);
        if (!b || b.householdId !== actor.profileId) throw notFound();
        const charge = PAID.has(b.state) ? await deps.settlement.approvedCharge(bookingId, tx) : null;
        const p = cancellationPreview(b.state, charge?.chargedCents ?? null, await penaltiesOf(deps.settings));

        if (!p.allowed) {
          throw p.reason === 'en_ejecucion'
            ? new Conflict('El servicio ya empezó o terminó: no se puede cancelar. Abra un ticket de soporte', 'cancellation_not_allowed')
            : new Conflict('La reserva ya está cancelada', 'booking_cancelled');
        }
        if (p.retainedCents !== input.acceptedRetainedCents) {
          throw new Conflict('La penalidad cambió; revise la nueva vista previa', 'penalty_changed', {
            vistaPrevia: {
              estado: p.state, porcentaje: p.percent, montoCobradoCentavos: p.chargedCents,
              montoRetenidoCentavos: p.retainedCents, montoReembolsoCentavos: p.refundCents,
            },
          });
        }

        const done = await deps.bookings.cancelFrom(bookingId, CANCELLABLE, input.reason, tx);
        if (!done) throw new Conflict('La reserva cambió de estado; intente de nuevo', 'booking_not_cancellable');
        await deps.supply.releaseSlot(done.slotId, tx);
        if (charge) await deps.settlement.settle(bookingId, p.retainedCents, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId, payload: { porHogar: true } }, tx);
        return { ...toView(p), state: 'cancelada' };
      });
    },
  };
}
