import { cancellationPreview, type CancellationPenalties, type CancellationPreview } from '../../domain/bookings/cancellation-policy.js';
import type { BookingTransitions } from '../../domain/bookings/repositories/bookings.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CancellationSettlement } from '../payments/contract.js';
import type { BookingCancellationService, CancellationView } from './contract.js';

export interface BookingCancellationDeps {
  bookings: Pick<BookingTransitions, 'payable' | 'cancelFrom'>;
  settlement: CancellationSettlement;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  enqueue: EnqueueEvent;
  unitOfWork: UnidadDeTrabajo;
  penalties: CancellationPenalties;
}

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
  const notFound = () => new NoEncontrado('Reserva no encontrada', 'reserva_no_encontrada');

  return {
    async preview(actor, bookingId) {
      const b = await deps.bookings.payable(bookingId);
      if (!b || b.householdId !== actor.profileId) throw notFound();
      const charge = PAID.has(b.state) ? await deps.settlement.approvedCharge(bookingId) : null;
      return toView(cancellationPreview(b.state, charge?.chargedCents ?? null, deps.penalties));
    },

    async cancel(actor, bookingId, input) {
      return deps.unitOfWork.ejecutar(async (tx) => {
        const b = await deps.bookings.payable(bookingId, tx);
        if (!b || b.householdId !== actor.profileId) throw notFound();
        const charge = PAID.has(b.state) ? await deps.settlement.approvedCharge(bookingId, tx) : null;
        const p = cancellationPreview(b.state, charge?.chargedCents ?? null, deps.penalties);

        if (!p.allowed) {
          throw p.reason === 'en_ejecucion'
            ? new Conflicto('El servicio ya empezó o terminó: no se puede cancelar. Abra un ticket de soporte', 'cancelacion_no_permitida')
            : new Conflicto('La reserva ya está cancelada', 'reserva_cancelada');
        }
        if (p.retainedCents !== input.acceptedRetainedCents) {
          throw new Conflicto('La penalidad cambió; revise la nueva vista previa', 'penalidad_cambio', {
            vistaPrevia: {
              estado: p.state, porcentaje: p.percent, montoCobradoCentavos: p.chargedCents,
              montoRetenidoCentavos: p.retainedCents, montoReembolsoCentavos: p.refundCents,
            },
          });
        }

        const done = await deps.bookings.cancelFrom(bookingId, CANCELLABLE, input.reason, tx);
        if (!done) throw new Conflicto('La reserva cambió de estado; intente de nuevo', 'reserva_no_cancelable');
        await deps.supply.releaseSlot(done.slotId, tx);
        if (charge) await deps.settlement.settle(bookingId, p.retainedCents, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId, payload: { porHogar: true } }, tx);
        return { ...toView(p), state: 'cancelada' };
      });
    },
  };
}
