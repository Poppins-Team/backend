/** Métricas de la empresa en un rango (CP4.5). Montos en centavos. */
export interface CompanyMetrics {
  /** Servicios completados por categoría (fecha de la reserva en el rango). */
  servicesByCategory: { categoryId: string; categoryName: string; completed: number }[];
  /** Pagos aprobados o reembolsados de reservas del rango: cobrado − reembolsado. */
  grossCents: number;
  netCents: number;
  commissionCents: number;
  refundedCents: number;
  paidBookings: number;
  /** Bruto / reservas pagadas (0 si no hay). */
  averageTicketCents: number;
  /** Promedio semanal de las reseñas no ocultas (semana ISO, lunes). */
  ratingTrend: { weekStart: string; average: number; reviews: number }[];
  /** Llegadas registradas: puntual si `hora_llegada_real <= fecha_hora + tolerancia` (DC-5). */
  punctuality: { measured: number; onTime: number; rate: number | null };
  /** Hogares con 2 o más reservas completadas en el rango. */
  repurchase: { households: number; repeatHouseholds: number; rate: number | null };
}

export interface CompanyPayment {
  paymentId: string;
  bookingId: string;
  bookingCode: string;
  bookingDate: Date;
  state: string;
  chargedCents: number;
  commissionCents: number;
  netCents: number;
  refundedCents: number;
  settlementState: 'por_liquidar' | 'liquidada';
  settledAt: Date | null;
  transactionDate: Date | null;
}

export interface CompanyReview {
  reviewId: string;
  bookingId: string;
  bookingCode: string;
  rating: number;
  comment: string | null;
  tags: string[];
  moderation: 'visible' | 'reportada' | 'oculta';
  createdAt: Date;
}

export interface CompanyReviewSummary {
  average: number;
  total: number;
  byStars: Record<1 | 2 | 3 | 4 | 5, number>;
}

/** Vistas cruzadas de la empresa (módulo company_operations, mandato **L**: pagos, reseñas y reservas). */
export interface CompanyInsightsQueries {
  metrics(companyId: string, range: { from: Date; to: Date }, toleranceMinutes: number): Promise<CompanyMetrics>;
  payments(companyId: string, filter: { settlementState?: 'por_liquidar' | 'liquidada'; query?: string; from?: Date; to?: Date }, page: { limit: number; offset: number }): Promise<{ items: CompanyPayment[]; total: number }>;
  pendingSettlement(companyId: string): Promise<{ paymentsNetCents: number; chargesCents: number; creditsCents: number }>;
  reviews(companyId: string, filter: { ratings?: number[]; sort?: 'fecha' | 'calificacion'; direction?: 'asc' | 'desc' }, page: { limit: number; offset: number }): Promise<{ items: CompanyReview[]; total: number; summary: CompanyReviewSummary }>;
}
