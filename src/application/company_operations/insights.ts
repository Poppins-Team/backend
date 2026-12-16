import type { SettingsProvider } from '../administration/contract.js';
import type { CompanyInsightsQueries, CompanyMetrics } from '../../domain/company_operations/repositories/company-insights.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Clock } from '../../shared/clock.js';
import { toCsv, type CsvValue } from '../../shared/csv.js';
import { Conflict, ValidationError, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import { settlementTotalCents } from '../../domain/payments/settlement.js';
import type { RecordAudit } from '../audit/contract.js';
import type { ReportReview } from '../reviews/contract.js';
import type { CompanyInsightsService } from './contract.js';

export interface CompanyInsightsDeps {
  queries: CompanyInsightsQueries;
  reportReview: ReportReview;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  clock: Clock;
  /** Los minutos de gracia para contar una llegada como puntual salen de los parámetros generales. */
  settings: SettingsProvider;
}

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 30;
/** Un año: las métricas son agregados, no listados. */
const MAX_DAYS = 366;

function metricsToCsv(from: Date, to: Date, toleranceMinutes: number, m: CompanyMetrics): string {
  const rows: CsvValue[][] = [
    ['metrica', 'detalle', 'valor'],
    ['desde', '', from.toISOString()],
    ['hasta', '', to.toISOString()],
    ['ingresos_brutos_centavos', '', m.grossCents],
    ['ingresos_netos_centavos', '', m.netCents],
    ['comision_centavos', '', m.commissionCents],
    ['reembolsado_centavos', '', m.refundedCents],
    ['reservas_pagadas', '', m.paidBookings],
    ['ticket_promedio_centavos', '', m.averageTicketCents],
    ['puntualidad_medidas', `tolerancia ${toleranceMinutes} min`, m.punctuality.measured],
    ['puntualidad_a_tiempo', '', m.punctuality.onTime],
    ['puntualidad_tasa', '', m.punctuality.rate],
    ['recompra_hogares', '', m.repurchase.households],
    ['recompra_hogares_repiten', '', m.repurchase.repeatHouseholds],
    ['recompra_tasa', '', m.repurchase.rate],
    ...m.servicesByCategory.map((c) => ['servicios_completados', c.categoryName, c.completed]),
    ...m.ratingTrend.map((t) => ['calificacion_semanal', t.weekStart, t.average]),
  ];
  return toCsv(rows);
}

/** Métricas, pagos y reseñas de la empresa (CP4.5). */
export function createCompanyInsightsService(deps: CompanyInsightsDeps): CompanyInsightsService {
  function companyOf(actor: ActorContext): string {
    if (!actor.companyId) throw new NotFound('Recurso no encontrado');
    return actor.companyId;
  }

  function range(q: { from?: Date; to?: Date }): { from: Date; to: Date } {
    const to = q.to ?? deps.clock.now();
    const from = q.from ?? new Date(to.getTime() - DEFAULT_DAYS * DAY_MS);
    if (to.getTime() <= from.getTime() || to.getTime() - from.getTime() > MAX_DAYS * DAY_MS) {
      throw new ValidationError(`Rango de fechas inválido (máximo ${MAX_DAYS} días)`, undefined, 'invalid_range');
    }
    return { from, to };
  }

  async function metrics(actor: ActorContext, q: { from?: Date; to?: Date }) {
    const r = range(q);
    const toleranceMinutes = (await deps.settings.current()).punctualityToleranceMinutes;
    return { ...r, toleranceMinutes, metrics: await deps.queries.metrics(companyOf(actor), r, toleranceMinutes) };
  }

  const page = (q: { page?: number; limit?: number }) =>
    normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });

  return {
    metrics,

    async metricsCsv(actor, q) {
      const m = await metrics(actor, q);
      return metricsToCsv(m.from, m.to, m.toleranceMinutes, m.metrics);
    },

    async payments(actor, q) {
      const p = page(q);
      const companyId = companyOf(actor);
      const [result, pending] = await Promise.all([
        deps.queries.payments(companyId,
          {
            ...(q.settlementState ? { settlementState: q.settlementState } : {}),
            ...(q.query ? { query: q.query } : {}),
            ...(q.from ? { from: q.from } : {}),
            ...(q.to ? { to: q.to } : {}),
          },
          { limit: p.limit, offset: p.offset }),
        deps.queries.pendingSettlement(companyId),
      ]);
      const pendingNetCents = settlementTotalCents(pending.paymentsNetCents, pending.chargesCents, pending.creditsCents);
      return { ...result, summary: { pendingNetCents }, page: p.page, limit: p.limit };
    },

    async reviews(actor, q) {
      const p = page(q);
      const result = await deps.queries.reviews(companyOf(actor),
        { ratings: q.ratings, sort: q.sort, direction: q.direction },
        { limit: p.limit, offset: p.offset });
      return { ...result, page: p.page, limit: p.limit };
    },

    async reportReview(actor, reviewId, reason) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.run(async (tx) => {
        const outcome = await deps.reportReview(companyId, reviewId, tx, reason);
        if (outcome === 'reported') await deps.audit({ actor, action: 'reportar_resena', entity: 'resena', entityId: reviewId, ...(reason ? { detail: { motivo: reason } } : {}) }, tx);
        return outcome;
      });
      if (result === 'not_found') throw new NotFound('Reseña no encontrada', 'review_not_found');
      if (result === 'not_visible') throw new Conflict('La reseña ya fue reportada o está oculta', 'review_not_reportable');
    },
  };
}
