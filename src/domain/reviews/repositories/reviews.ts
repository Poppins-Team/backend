import type { Transaccion } from '../../common/unit-of-work.js';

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
}

/** Reseñas (módulo reviews, mandato **LE**: `resena` y `resena_etiqueta`). */
export interface Reviews {
  /** Null si la reserva ya tenía reseña (UNIQUE(id_reserva)); así dos envíos simultáneos no crean dos. */
  insert(review: NewReview, tx: Transaccion): Promise<{ reviewId: string } | null>;
  getForHousehold(householdId: string, reviewId: string, tx?: Transaccion): Promise<ReviewView | null>;
  listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number }>;
  /**
   * La empresa reporta una reseña suya (CP4.5): `visible` → `reportada`. Sigue contando en la reputación hasta que
   * un administrador la oculte (M-004). `not_found` si no es de la empresa; `not_visible` si ya estaba reportada u oculta.
   */
  report(companyId: string, reviewId: string, tx: Transaccion): Promise<'reported' | 'not_found' | 'not_visible'>;
}

/** Moderación de reseñas por soporte (módulo reviews, mandato **LE**, CP6.4). */
export interface ReviewModeration {
  /** Soporte (CP6.4): reseñas por estado de moderación. */
  listForAdmin(filter: { moderation?: ReviewView['moderation'] }, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number }>;
  getForAdmin(reviewId: string, tx?: Transaccion): Promise<ReviewView | null>;
  /** Fija la moderación (`visible` u `oculta`); el trigger recalcula la reputación (M-004). False si no existe. */
  moderate(reviewId: string, state: 'visible' | 'oculta', tx: Transaccion): Promise<boolean>;
}
