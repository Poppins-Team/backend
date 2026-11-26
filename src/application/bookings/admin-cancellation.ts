import type { BookingTransitions } from '../../domain/bookings/repositories/bookings.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CancellationSettlement } from '../payments/contract.js';
import type { AdminBookingService } from './contract.js';

export interface AdminBookingDeps {
  bookings: Pick<BookingTransitions, 'payable' | 'cancelFrom'>;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  settlement: CancellationSettlement;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
}

/** Estados desde los que un administrador cancela por intervención (§7.1). */
const CANCELLABLE = ['confirmada', 'en_camino'] as const;

/** Cancelación por intervención (CP6.4): la reserva bloqueada, `UPDATE` condicionado, reembolso del 100 % y bitácora. */
export function createAdminBookingService(deps: AdminBookingDeps): AdminBookingService {
  return {
    async cancel(actor, bookingId, reason) {
      return deps.unitOfWork.ejecutar(async (tx) => {
        const b = await deps.bookings.payable(bookingId, tx);
        if (!b) throw new NoEncontrado('Reserva no encontrada', 'reserva_no_encontrada');
        if (!(CANCELLABLE as readonly string[]).includes(b.state)) {
          throw new Conflicto('Solo se cancela por intervención una reserva confirmada o en camino; después, la vía es el ticket', 'cancelacion_no_permitida');
        }
        const done = await deps.bookings.cancelFrom(bookingId, CANCELLABLE, reason, tx);
        if (!done) throw new Conflicto('La reserva cambió de estado; intente de nuevo', 'cancelacion_no_permitida');
        await deps.supply.releaseSlot(done.slotId, tx);
        // §7.4: intervención → nada retenido, reembolso del 100 %.
        const { refundCents } = await deps.settlement.settle(bookingId, 0, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId, payload: { porIntervencion: true } }, tx);
        await deps.audit({ actor, action: 'cancelar_reserva', entity: 'reserva', entityId: bookingId, detail: { motivo: reason } }, tx);
        return { bookingId, state: 'cancelada' as const, refundCents };
      });
    },
  };
}
