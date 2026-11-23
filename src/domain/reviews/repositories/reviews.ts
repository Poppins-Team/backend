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
}
