import type { CompanyInsightsQueries, CompanyMetrics } from '../../domain/company_operations/repositories/company-insights.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Reloj } from '../../shared/clock.js';
import { Conflicto, ErrorValidacion, NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { RecordAudit } from '../audit/contract.js';
import type { ReportReview } from '../reviews/contract.js';
import type { CompanyInsightsService } from './contract.js';

export interface CompanyInsightsDeps {
  queries: CompanyInsightsQueries;
  reportReview: ReportReview;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
  clock: Reloj;
  /** Minutos de gracia para contar una llegada como puntual (`PUNCTUALITY_TOLERANCE_MINUTES`). */
  toleranceMinutes: number;
}

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 30;
/** Un año: las métricas son agregados, no listados. */
const MAX_DAYS = 366;

/** Un valor seguro para CSV: entre comillas y sin fórmulas (un texto que empiece con =, +, - o @ se antepone con '). */
function csvCell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(from: Date, to: Date, toleranceMinutes: number, m: CompanyMetrics): string {
  const rows: (string | number | null)[][] = [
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
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Métricas, pagos y reseñas de la empresa (CP4.5). */
export function createCompanyInsightsService(deps: CompanyInsightsDeps): CompanyInsightsService {
  function companyOf(actor: ActorContext): string {
    if (!actor.companyId) throw new NoEncontrado('Recurso no encontrado');
    return actor.companyId;
  }

  function range(q: { from?: Date; to?: Date }): { from: Date; to: Date } {
    const to = q.to ?? deps.clock.ahora();
    const from = q.from ?? new Date(to.getTime() - DEFAULT_DAYS * DAY_MS);
    if (to.getTime() <= from.getTime() || to.getTime() - from.getTime() > MAX_DAYS * DAY_MS) {
      throw new ErrorValidacion(`Rango de fechas inválido (máximo ${MAX_DAYS} días)`, undefined, 'rango_invalido');
    }
    return { from, to };
  }

  async function metrics(actor: ActorContext, q: { from?: Date; to?: Date }) {
    const r = range(q);
    return { ...r, toleranceMinutes: deps.toleranceMinutes, metrics: await deps.queries.metrics(companyOf(actor), r, deps.toleranceMinutes) };
  }

  const page = (q: { page?: number; limit?: number }) =>
    normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });

  return {
    metrics,

    async metricsCsv(actor, q) {
      const m = await metrics(actor, q);
      return toCsv(m.from, m.to, m.toleranceMinutes, m.metrics);
    },

    async payments(actor, q) {
      const p = page(q);
      const result = await deps.queries.payments(companyOf(actor), q.settlementState ? { settlementState: q.settlementState } : {}, { limit: p.limite, offset: p.desplazamiento });
      return { ...result, page: p.pagina, limit: p.limite };
    },

    async reviews(actor, q) {
      const p = page(q);
      const result = await deps.queries.reviews(companyOf(actor), { limit: p.limite, offset: p.desplazamiento });
      return { ...result, page: p.pagina, limit: p.limite };
    },

    async reportReview(actor, reviewId) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.ejecutar(async (tx) => {
        const outcome = await deps.reportReview(companyId, reviewId, tx);
        if (outcome === 'reported') await deps.audit({ actor, action: 'reportar_resena', entity: 'resena', entityId: reviewId }, tx);
        return outcome;
      });
      if (result === 'not_found') throw new NoEncontrado('Reseña no encontrada', 'resena_no_encontrada');
      if (result === 'not_visible') throw new Conflicto('La reseña ya fue reportada o está oculta', 'resena_no_reportable');
    },
  };
}
