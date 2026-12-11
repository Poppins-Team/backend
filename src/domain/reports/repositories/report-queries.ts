/** Tipos de reporte del administrador (CP6.5). */
export const REPORT_TYPES = ['ingresos', 'reservas', 'calificaciones', 'empresas'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export interface IncomeRow {
  key: string;
  payments: number;
  grossCents: number;
  refundedCents: number;
  commissionCents: number;
  netCents: number;
}

/** BACKEND-3 G8: ajustes sin anular creados en el rango, de un tipo. */
export interface AdjustmentTotals {
  count: number;
  amountCents: number;
}

/** Ingresos de los pagos cobrados (aprobados o reembolsados) por fecha de transacción. */
export interface IncomeReport {
  byCategory: IncomeRow[];
  /** Por medio de pago (la pasarela simulada es una sola; se separa por tipo de método). */
  byMethod: IncomeRow[];
  totals: Omit<IncomeRow, 'key'>;
  /** BACKEND-3 G8: cargos y abonos a empresas, aparte (no entran en `totals`: no son cobros). */
  adjustments: { charges: AdjustmentTotals; credits: AdjustmentTotals };
}

export interface CountRow {
  key: string;
  count: number;
}

export interface RatingTrendRow {
  /** Mes (`AAAA-MM`) en la zona del negocio. */
  period: string;
  reviews: number;
  average: number;
}

/** Reportes del administrador (módulo reports, mandato **L**, CP6.5). Rango `[from, to)`. */
export interface ReportQueries {
  income(from: Date, to: Date): Promise<IncomeReport>;
  /** Reservas creadas en el rango, por estado. */
  bookingsByState(from: Date, to: Date): Promise<CountRow[]>;
  /** Reseñas no ocultas creadas en el rango, por mes. */
  ratingTrend(from: Date, to: Date, timeZone: string): Promise<RatingTrendRow[]>;
  /** Empresas creadas en el rango, por estado operativo. */
  companiesByState(from: Date, to: Date): Promise<CountRow[]>;
}
