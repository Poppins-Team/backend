import type { ActorContext } from '../../domain/identity/actor.js';
import type { CountRow, IncomeReport, RatingTrendRow, ReportType } from '../../domain/reports/repositories/report-queries.js';
export type { AdjustmentTotals, CountRow, IncomeReport, IncomeRow, RatingTrendRow, ReportType } from '../../domain/reports/repositories/report-queries.js';
export { REPORT_TYPES } from '../../domain/reports/repositories/report-queries.js';

interface ReportBase {
  from: Date;
  to: Date;
}

export type ReportResult =
  | (ReportBase & { type: 'ingresos'; income: IncomeReport })
  | (ReportBase & { type: 'reservas'; rows: CountRow[] })
  | (ReportBase & { type: 'calificaciones'; trend: RatingTrendRow[] })
  | (ReportBase & { type: 'empresas'; rows: CountRow[] });

/**
 * Reportes del administrador (CP6.5, §6.4: todos los niveles). Rango por defecto, los últimos 30 días; máximo 366.
 * El CSV neutraliza fórmulas (una celda que empieza con = + - @ se escapa).
 */
export interface ReportsService {
  report(actor: ActorContext, type: ReportType, q: { from?: Date; to?: Date }): Promise<ReportResult>;
  csv(actor: ActorContext, type: ReportType, q: { from?: Date; to?: Date }): Promise<string>;
}
