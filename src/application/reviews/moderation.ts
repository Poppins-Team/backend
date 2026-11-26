import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { ReviewModeration } from '../../domain/reviews/repositories/reviews.js';
import { NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { RecordAudit } from '../audit/contract.js';
import type { ReviewModerationService } from './contract.js';

export interface ReviewModerationDeps {
  reviews: ReviewModeration;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
}

/** Moderación de reseñas (CP6.4). El texto del hogar se devuelve tal cual: la API responde JSON, nunca HTML (RS-10). */
export function createReviewModerationService(deps: ReviewModerationDeps): ReviewModerationService {
  const notFound = () => new NoEncontrado('Reseña no encontrada', 'resena_no_encontrada');

  return {
    async list(_actor, q) {
      const page = normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });
      const r = await deps.reviews.listForAdmin(q.moderation ? { moderation: q.moderation } : {}, { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    async moderate(actor, reviewId, state) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (!(await deps.reviews.moderate(reviewId, state, tx))) throw notFound();
        await deps.audit({ actor, action: 'moderar_resena', entity: 'resena', entityId: reviewId, detail: { estado: state } }, tx);
      });
      const review = await deps.reviews.getForAdmin(reviewId);
      if (!review) throw notFound();
      return review;
    },
  };
}
