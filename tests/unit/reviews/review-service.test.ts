import { describe, expect, it } from 'vitest';
import { createReviewService } from '../../../src/application/reviews/review-service.js';
import type { OutboxEvent } from '../../../src/domain/audit/repositories/outbox.js';
import type { BookingState, PayableBooking } from '../../../src/domain/bookings/repositories/bookings.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { NewReview, ReviewView } from '../../../src/domain/reviews/repositories/reviews.js';

/** Reseñar con dobles en memoria (CP3.6, RN-02). */
const actor: ActorContext = { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' };

function setup(state: BookingState, owner = 'hogar-1') {
  const booking: PayableBooking = { bookingId: 'r-1', householdId: owner, code: 'PP-AAAAAA', state, subtotalCents: 100_000, totalCents: 100_000, createdAt: new Date(), slotId: 'c-1' };
  const stored = new Map<string, NewReview & { reviewId: string }>();
  const events: OutboxEvent[] = [];
  const pages: { limit: number; offset: number }[] = [];
  const view = (r: NewReview & { reviewId: string }): ReviewView => ({
    reviewId: r.reviewId, bookingId: r.bookingId, companyId: 'e-1', companyName: 'Empresa', rating: r.rating, comment: r.comment,
    tags: [...r.tags], moderation: 'visible', createdAt: new Date('2026-12-01T10:00:00Z'),
  });
  const service = createReviewService({
    bookings: { payable: async (id) => (id === 'r-1' ? booking : null) },
    reviews: {
      insert: async (r) => {
        if ([...stored.values()].some((x) => x.bookingId === r.bookingId)) return null;
        const reviewId = `res-${stored.size + 1}`;
        stored.set(reviewId, { ...r, reviewId });
        return { reviewId };
      },
      getForHousehold: async (_h, id) => { const r = stored.get(id); return r ? view(r) : null; },
      listPublicForCompany: async () => null,
      listForHousehold: async (_h, page) => { pages.push(page); return { items: [...stored.values()].map(view), total: stored.size }; },
      report: async () => 'not_found',
    },
    enqueue: async (e) => { events.push(e); },
    unitOfWork: { run: (work) => work({ type: 'transaction' }) },
  });
  return { service, stored, events, pages };
}

describe('reseñar', () => {
  it('PR-36-001 · una reserva propia completada se reseña con calificación, comentario y etiquetas sin repetir, y se encola resena_recibida [RF-07, RN-02]', async () => {
    const { service, stored, events } = setup('completada');
    const review = await service.create(actor, 'r-1', { rating: 5, comment: 'Excelente', tags: ['puntual', 'amable', 'puntual'] });
    expect(review).toMatchObject({ reviewId: 'res-1', bookingId: 'r-1', rating: 5, comment: 'Excelente', tags: ['puntual', 'amable'] });
    expect(stored.get('res-1')).toMatchObject({ bookingId: 'r-1', rating: 5, comment: 'Excelente', tags: ['puntual', 'amable'] });
    expect(events).toEqual([{ eventType: 'resena_recibida', aggregate: 'resena', aggregateId: 'res-1', payload: { idReserva: 'r-1' } }]);
  });

  it('PR-36-002 · una segunda reseña de la misma reserva → Conflicto ya_resenada y no encola otro evento [RN-02]', async () => {
    const { service, events } = setup('completada');
    await service.create(actor, 'r-1', { rating: 4, tags: [] });
    await expect(service.create(actor, 'r-1', { rating: 1, tags: [] })).rejects.toMatchObject({ httpStatus: 409, code: 'already_reviewed', message: 'La reserva ya fue reseñada' });
    expect(events).toHaveLength(1);
  });

  it('PR-36-003 · una reserva no completada → Conflicto reserva_no_completada; una ajena o inexistente → NoEncontrado [RN-02, RS-07]', async () => {
    for (const state of ['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'cancelada'] as const) {
      await expect(setup(state).service.create(actor, 'r-1', { rating: 5, tags: [] })).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_completed' });
    }
    await expect(setup('completada', 'hogar-2').service.create(actor, 'r-1', { rating: 5, tags: [] })).rejects.toMatchObject({ httpStatus: 404, code: 'booking_not_found' });
    await expect(setup('completada').service.create(actor, 'r-9', { rating: 5, tags: [] })).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('PR-36-004 · el listado usa página 1 y límite 20 por defecto, tope 50, y calcula el offset [RF-07]', async () => {
    const { service, pages } = setup('completada');
    expect(await service.list(actor, {})).toMatchObject({ page: 1, limit: 20, total: 0 });
    await service.list(actor, { page: 3, limit: 10 });
    await service.list(actor, { limit: 500 });
    expect(pages).toEqual([{ limit: 20, offset: 0 }, { limit: 10, offset: 20 }, { limit: 50, offset: 0 }]);
  });
});
