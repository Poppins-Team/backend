import type { DateRange, SortDirection } from '../../../shared/list-query.js';
import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `etiqueta_resena`. */
export const REVIEW_TAGS = ['puntual', 'detallista', 'amable', 'eficiente'] as const;
export type ReviewTag = (typeof REVIEW_TAGS)[number];

export interface NewReview {
  bookingId: string;
  rating: number;
  comment: string | null;
  tags: readonly ReviewTag[];
}

export interface ReviewView {
  reviewId: string;
  bookingId: string;
  companyId: string;
  companyName: string;
  rating: number;
  comment: string | null;
  tags: ReviewTag[];
  /** `visible`, `reportada` u `oculta` (la modera soporte, CP6.4). */
  moderation: 'visible' | 'reportada' | 'oculta';
  createdAt: Date;
  /** Por qué la empresa la reportó (M-017); solo la ve la administración. */
  reportReason?: string;
  reportedAt?: Date;
}

/** Reseñas (módulo reviews, mandato **LE**: `resena` y `resena_etiqueta`). */
export interface Reviews {
  /** Null si la reserva ya tenía reseña (UNIQUE(id_reserva)); así dos envíos simultáneos no crean dos. */
  insert(review: NewReview, tx: Transaction): Promise<{ reviewId: string } | null>;
  getForHousehold(householdId: string, reviewId: string, tx?: Transaction): Promise<ReviewView | null>;
  /** BE-019: reseñas visibles y reportadas de una empresa certificada, sin datos del autor; null si la empresa no existe o no está certificada. */
  listPublicForCompany(companyId: string, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number } | null>;
  listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number }>;
  /**
   * La empresa reporta una reseña suya (CP4.5): `visible` → `reportada`. Sigue contando en la reputación hasta que
   * un administrador la oculte (M-004). `not_found` si no es de la empresa; `not_visible` si ya estaba reportada u oculta.
   */
  report(companyId: string, reviewId: string, tx: Transaction, reason?: string): Promise<'reported' | 'not_found' | 'not_visible'>;
}

export interface AdminReviewFilter extends DateRange {
  moderation?: ReviewView['moderation'];
  companyId?: string;
  rating?: number;
  sort?: 'createdAt' | 'rating';
  direction?: SortDirection;
}

/** Moderación de reseñas por soporte (módulo reviews, mandato **LE**, CP6.4). */
export interface ReviewModeration {
  /** Soporte (CP6.4): reseñas por estado de moderación. */
  listForAdmin(filter: AdminReviewFilter, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number; summary: { average: number | null } }>;
  getForAdmin(reviewId: string, tx?: Transaction): Promise<ReviewView | null>;
  /** Fija la moderación (`visible` u `oculta`); el trigger recalcula la reputación (M-004). False si no existe. */
  moderate(reviewId: string, state: 'visible' | 'oculta', tx: Transaction): Promise<boolean>;
}
