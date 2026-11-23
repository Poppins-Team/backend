import type { Transaccion } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { ReviewTag, ReviewView } from '../../domain/reviews/repositories/reviews.js';
export type { ReviewTag, ReviewView };
export { REVIEW_TAGS } from '../../domain/reviews/repositories/reviews.js';

/**
 * Contrato de reviews para la empresa (CP4.5): reportar una reseña suya (`visible` → `reportada`). Sigue contando en
 * la reputación hasta que un administrador la oculte (M-004).
 */
export type ReportReview = (companyId: string, reviewId: string, tx: Transaccion) => Promise<'reported' | 'not_found' | 'not_visible'>;

/** Reseñas del hogar (CP3.6, RF-07, RN-02). */
export interface ReviewService {
  create(actor: ActorContext, bookingId: string, input: { rating: number; comment?: string; tags: readonly ReviewTag[] }): Promise<ReviewView>;
  list(actor: ActorContext, page: { page?: number; limit?: number }): Promise<{ items: ReviewView[]; total: number; page: number; limit: number }>;
}
