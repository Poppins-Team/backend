import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { AdminReviewFilter, ReviewTag, ReviewView } from '../../domain/reviews/repositories/reviews.js';
export type { ReviewTag, ReviewView };
export { REVIEW_TAGS } from '../../domain/reviews/repositories/reviews.js';

/**
 * Contrato de reviews para la empresa (CP4.5): reportar una reseña suya (`visible` → `reportada`). Sigue contando en
 * la reputación hasta que un administrador la oculte (M-004).
 */
export type ReportReview = (companyId: string, reviewId: string, tx: Transaction, reason?: string) => Promise<'reported' | 'not_found' | 'not_visible'>;

/**
 * Moderación de reseñas por soporte (CP6.4): ocultar una reseña la saca de la reputación y del perfil público; volver a
 * `visible` la devuelve. El trigger recalcula `calificacion_promedio` y `total_resenas` (M-004). Queda en la bitácora.
 */
export interface ReviewModerationService {
  list(actor: ActorContext, q: AdminReviewFilter & { page?: number; limit?: number }): Promise<{ items: ReviewView[]; total: number; page: number; limit: number; summary: { average: number | null } }>;
  /** BACKEND-3 G7: con `motivo` obligatorio, que va a la bitácora junto con el estado anterior y el nuevo. */
  moderate(actor: ActorContext, reviewId: string, state: 'visible' | 'oculta', reason: string): Promise<ReviewView>;
}

/** Reseñas del hogar (CP3.6, RF-07, RN-02). */
export interface ReviewService {
  create(actor: ActorContext, bookingId: string, input: { rating: number; comment?: string; tags: readonly ReviewTag[] }): Promise<ReviewView>;
  list(actor: ActorContext, page: { page?: number; limit?: number }): Promise<{ items: ReviewView[]; total: number; page: number; limit: number }>;
  /** BE-019: reseñas públicas de una empresa certificada; 404 si no existe o no está certificada. */
  listForCompany(companyId: string, page: { page?: number; limit?: number }): Promise<{ items: ReviewView[]; total: number; page: number; limit: number }>;
}
