import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ReviewModeration } from '../../domain/reviews/repositories/reviews.js';
import { NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { RecordAudit } from '../audit/contract.js';
import type { ReviewModerationService } from './contract.js';

export interface ReviewModerationDeps {
  reviews: ReviewModeration;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
}

/** Moderación de reseñas (CP6.4). El texto del hogar se devuelve tal cual: la API responde JSON, nunca HTML (RS-10). */
export function createReviewModerationService(deps: ReviewModerationDeps): ReviewModerationService {
  const notFound = () => new NotFound('Reseña no encontrada', 'review_not_found');

  return {
    async list(_actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.reviews.listForAdmin(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit, summary: r.summary };
    },

    async moderate(actor, reviewId, state, reason) {
      await deps.unitOfWork.run(async (tx) => {
        const before = await deps.reviews.getForAdmin(reviewId, tx);
        if (!before || !(await deps.reviews.moderate(reviewId, state, tx))) throw notFound();
        await deps.audit({
          actor, action: 'moderar_resena', entity: 'resena', entityId: reviewId, detail: { estado: state }, reason,
          previousValue: JSON.stringify({ estadoModeracion: before.moderation }), newValue: JSON.stringify({ estadoModeracion: state }),
        }, tx);
      });
      const review = await deps.reviews.getForAdmin(reviewId);
      if (!review) throw notFound();
      return review;
    },
  };
}
