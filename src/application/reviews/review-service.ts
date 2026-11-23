import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { Reviews } from '../../domain/reviews/repositories/reviews.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { BookingPaymentTransitions } from '../bookings/contract.js';
import type { ReviewService } from './contract.js';

export interface ReviewDeps {
  reviews: Reviews;
  /** Lectura de la reserva con la fila bloqueada dentro de la transacción (contrato de bookings). */
  bookings: Pick<BookingPaymentTransitions, 'payable'>;
  enqueue: EnqueueEvent;
  unitOfWork: UnidadDeTrabajo;
}

/**
 * Reseñar (CP3.6, RN-02): solo una reserva propia, `completada` y sin reseña previa. El trigger de la base es la
 * segunda barrera y recalcula la reputación de la empresa. La reseña no cambia el estado de la reserva (§7.1).
 */
export function createReviewService(deps: ReviewDeps): ReviewService {
  return {
    async create(actor, bookingId, input) {
      return deps.unitOfWork.ejecutar(async (tx) => {
        const b = await deps.bookings.payable(bookingId, tx);
        if (!b || b.householdId !== actor.profileId) throw new NoEncontrado('Reserva no encontrada', 'reserva_no_encontrada');
        if (b.state !== 'completada') throw new Conflicto('Solo se puede reseñar una reserva completada', 'reserva_no_completada');
        const created = await deps.reviews.insert({
          bookingId, rating: input.rating, comment: input.comment ?? null, tags: [...new Set(input.tags)],
        }, tx);
        if (!created) throw new Conflicto('La reserva ya fue reseñada', 'ya_resenada');
        await deps.enqueue({ eventType: 'resena_recibida', aggregate: 'resena', aggregateId: created.reviewId, payload: { idReserva: bookingId } }, tx);
        const view = await deps.reviews.getForHousehold(actor.profileId, created.reviewId, tx);
        if (!view) throw new NoEncontrado('Reseña no encontrada', 'resena_no_encontrada');
        return view;
      });
    },

    async list(actor, page) {
      const limit = Math.min(page.limit ?? 20, 50);
      const pageNumber = page.page ?? 1;
      const result = await deps.reviews.listForHousehold(actor.profileId, { limit, offset: (pageNumber - 1) * limit });
      return { ...result, page: pageNumber, limit };
    },
  };
}
