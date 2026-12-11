import type { IncomeRow, ReportQueries } from '../../domain/reports/repositories/report-queries.js';
import type { Clock } from '../../shared/clock.js';
import { toCsv, type CsvValue } from '../../shared/csv.js';
import { ValidationError } from '../../shared/errors.js';
import type { ReportResult, ReportsService } from './contract.js';

export interface ReportsDeps {
  queries: ReportQueries;
  clock: Clock;
  /** Zona del negocio para agrupar por mes (D-17). */
  timeZone: string;
}

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

const incomeRow = (group: string, r: IncomeRow): CsvValue[] => [group, r.key, r.payments, r.grossCents, r.refundedCents, r.commissionCents, r.netCents];

function toRows(r: ReportResult): CsvValue[][] {
  const head: CsvValue[][] = [['desde', r.from.toISOString()], ['hasta', r.to.toISOString()]];
  switch (r.type) {
    case 'ingresos':
      return [
        ...head,
        ['grupo', 'clave', 'pagos', 'bruto_centavos', 'reembolsado_centavos', 'comision_centavos', 'neto_centavos'],
        ...r.income.byCategory.map((x) => incomeRow('categoria', x)),
        ...r.income.byMethod.map((x) => incomeRow('metodo_pago', x)),
        incomeRow('total', { key: '', ...r.income.totals }),
        // G8: los ajustes van aparte, con sus propias columnas.
        ['grupo', 'clave', 'cantidad', 'monto_centavos'],
        ['ajuste', 'cargo', r.income.adjustments.charges.count, r.income.adjustments.charges.amountCents],
        ['ajuste', 'abono', r.income.adjustments.credits.count, r.income.adjustments.credits.amountCents],
      ];
    case 'reservas':
    case 'empresas':
      return [...head, ['estado', 'cantidad'], ...r.rows.map((x) => [x.key, x.count])];
    case 'calificaciones':
      return [...head, ['mes', 'resenas', 'promedio'], ...r.trend.map((x) => [x.period, x.reviews, x.average])];
  }
}

/** Reportes del administrador (CP6.5). Solo lecturas (repositorio L): nada de esto escribe en la base. */
export function createReportsService(deps: ReportsDeps): ReportsService {
  function range(q: { from?: Date; to?: Date }): { from: Date; to: Date } {
    const to = q.to ?? deps.clock.now();
    const from = q.from ?? new Date(to.getTime() - DEFAULT_DAYS * DAY_MS);
    if (from >= to) throw new ValidationError('desde debe ser anterior a hasta', undefined, 'invalid_range');
    if (to.getTime() - from.getTime() > MAX_DAYS * DAY_MS) throw new ValidationError(`El rango máximo es de ${MAX_DAYS} días`, undefined, 'invalid_range');
    return { from, to };
  }

  async function report(type: ReportResult['type'], q: { from?: Date; to?: Date }): Promise<ReportResult> {
    const { from, to } = range(q);
    switch (type) {
      case 'ingresos': return { type, from, to, income: await deps.queries.income(from, to) };
      case 'reservas': return { type, from, to, rows: await deps.queries.bookingsByState(from, to) };
      case 'calificaciones': return { type, from, to, trend: await deps.queries.ratingTrend(from, to, deps.timeZone) };
      case 'empresas': return { type, from, to, rows: await deps.queries.companiesByState(from, to) };
    }
  }

  return {
    report: (_actor, type, q) => report(type, q),
    csv: async (_actor, type, q) => toCsv(toRows(await report(type, q))),
  };
}
