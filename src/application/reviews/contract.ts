import type { ActorContext } from '../../domain/identity/actor.js';
import type { ReviewTag, ReviewView } from '../../domain/reviews/repositories/reviews.js';
export type { ReviewTag, ReviewView };
export { REVIEW_TAGS } from '../../domain/reviews/repositories/reviews.js';

/** Reseñas del hogar (CP3.6, RF-07, RN-02). */
export interface ReviewService {
  create(actor: ActorContext, bookingId: string, input: { rating: number; comment?: string; tags: readonly ReviewTag[] }): Promise<ReviewView>;
  list(actor: ActorContext, page: { page?: number; limit?: number }): Promise<{ items: ReviewView[]; total: number; page: number; limit: number }>;
}
