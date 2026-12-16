import type { Pool } from 'pg';
import { escapeLike, likeContains, orderClause } from '../../../shared/list-query.js';
import type {
  CompanyInsightsQueries, CompanyMetrics, CompanyPayment, CompanyReview, CompanyReviewSummary,
} from '../../../domain/company_operations/repositories/company-insights.js';
import type { Mandate } from '../../../shared/mandate.js';
import { numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Métricas, pagos y reseñas de la empresa (módulo company_operations, §5.3): vistas cruzadas de solo lectura. */
export const MANDATE: Mandate = 'L';

const ratio = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 10_000) / 10_000);

export class CompanyInsightsPg extends PgRepository implements CompanyInsightsQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async metrics(companyId: string, range: { from: Date; to: Date }, toleranceMinutes: number): Promise<CompanyMetrics> {
    const params = [companyId, range.from, range.to];
    const inRange = 'r.id_empresa = $1 and r.fecha_hora >= $2 and r.fecha_hora < $3';
    const [byCategory, money, trend, punctuality, repurchase] = await Promise.all([
      this.query<{ id_categoria: string; nombre: string; n: number }>(undefined,
        `select r.id_categoria, r.categoria_nombre as nombre, count(*)::int as n
           from public.reserva r
          where ${inRange} and r.estado_reserva = 'completada'
          group by r.id_categoria, r.categoria_nombre order by n desc, r.categoria_nombre`, params),
      this.query<{ bruto: string; neto: string; comision: string; reembolsado: string; pagadas: number }>(undefined,
        `select coalesce(sum(p.monto_cobrado - p.monto_reembolsado), 0) as bruto, coalesce(sum(p.monto_neto), 0) as neto,
                coalesce(sum(p.comision_poppins), 0) as comision, coalesce(sum(p.monto_reembolsado), 0) as reembolsado,
                count(*)::int as pagadas
           from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
          where ${inRange} and p.estado in ('aprobado', 'reembolsado')`, params),
      this.query<{ semana: string; promedio: string; n: number }>(undefined,
        `select to_char(date_trunc('week', rs.fecha_creacion), 'YYYY-MM-DD') as semana,
                round(avg(rs.calificacion)::numeric, 2) as promedio, count(*)::int as n
           from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
          where r.id_empresa = $1 and rs.fecha_creacion >= $2 and rs.fecha_creacion < $3 and rs.estado_moderacion <> 'oculta'
          group by 1 order by 1`, params),
      this.query<{ medidas: number; puntuales: number }>(undefined,
        `select count(*)::int as medidas,
                count(*) filter (where r.hora_llegada_real <= r.fecha_hora + make_interval(mins => $4))::int as puntuales
           from public.reserva r
          where ${inRange} and r.hora_llegada_real is not null`, [...params, toleranceMinutes]),
      this.query<{ hogares: number; recompra: number }>(undefined,
        `select count(*)::int as hogares, count(*) filter (where n >= 2)::int as recompra
           from (select r.id_usuario, count(*) as n from public.reserva r
                  where ${inRange} and r.estado_reserva = 'completada' group by r.id_usuario) h`, params),
    ]);
    const m = money.rows[0]!;
    const grossCents = numericToCents(m.bruto);
    const p = punctuality.rows[0]!;
    const h = repurchase.rows[0]!;
    return {
      servicesByCategory: byCategory.rows.map((x) => ({ categoryId: x.id_categoria, categoryName: x.nombre, completed: x.n })),
      grossCents, netCents: numericToCents(m.neto), commissionCents: numericToCents(m.comision), refundedCents: numericToCents(m.reembolsado),
      paidBookings: m.pagadas, averageTicketCents: m.pagadas === 0 ? 0 : Math.round(grossCents / m.pagadas),
      ratingTrend: trend.rows.map((x) => ({ weekStart: x.semana, average: Number(x.promedio), reviews: x.n })),
      punctuality: { measured: p.medidas, onTime: p.puntuales, rate: ratio(p.puntuales, p.medidas) },
      repurchase: { households: h.hogares, repeatHouseholds: h.recompra, rate: ratio(h.recompra, h.hogares) },
    };
  }

  async payments(companyId: string, filter: { settlementState?: 'por_liquidar' | 'liquidada'; query?: string; from?: Date; to?: Date }, page: { limit: number; offset: number }): Promise<{ items: CompanyPayment[]; total: number }> {
    const params = [companyId, filter.settlementState ?? null,
      filter.query === undefined ? null : escapeLike(filter.query),
      filter.from ?? null, filter.to ?? null];
    const where = `where r.id_empresa = $1 and ($2::public.estado_liquidacion is null or p.estado_liquidacion = $2)
       and ($3::text is null or ${likeContains('r.codigo_reserva', 3)})
       and ($4::timestamptz is null or r.fecha_hora >= $4::timestamptz)
       and ($5::timestamptz is null or r.fecha_hora < $5::timestamptz)`;
    const [rows, count] = await Promise.all([
      this.query<{
        id_pago: string; id_reserva: string; codigo_reserva: string; fecha_hora: Date; estado: string; monto_cobrado: string;
        comision_poppins: string; monto_neto: string; monto_reembolsado: string; estado_liquidacion: CompanyPayment['settlementState'];
        fecha_liquidacion: Date | null; fecha_transaccion: Date | null;
      }>(undefined,
        `select p.id_pago, r.id_reserva, r.codigo_reserva, r.fecha_hora, p.estado, p.monto_cobrado, p.comision_poppins, p.monto_neto,
                p.monto_reembolsado, p.estado_liquidacion, p.fecha_liquidacion, p.fecha_transaccion
           from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
          ${where} order by r.fecha_hora desc, p.id_pago limit $6 offset $7`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined,
        `select count(*)::int as n from public.pago p join public.reserva r on r.id_reserva = p.id_reserva ${where}`, params),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((x) => ({
        paymentId: x.id_pago, bookingId: x.id_reserva, bookingCode: x.codigo_reserva, bookingDate: x.fecha_hora, state: x.estado,
        chargedCents: numericToCents(x.monto_cobrado), commissionCents: numericToCents(x.comision_poppins), netCents: numericToCents(x.monto_neto),
        refundedCents: numericToCents(x.monto_reembolsado), settlementState: x.estado_liquidacion, settledAt: x.fecha_liquidacion,
        transactionDate: x.fecha_transaccion,
      })),
    };
  }

  /** BE-014: sus condiciones son las de isSettleable y de lockPending. */
  async pendingSettlement(companyId: string): Promise<{ paymentsNetCents: number; chargesCents: number; creditsCents: number }> {
    const r = await this.query<{ neto_pagos: string; cargos: string; abonos: string }>(undefined,
      `select (select coalesce(sum(p.monto_neto), 0)
                 from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
                 where r.id_empresa = $1 and p.estado = 'aprobado' and r.estado_reserva = 'completada' and p.estado_liquidacion = 'por_liquidar') as neto_pagos,
              (select coalesce(sum(a.monto), 0)
                 from public.ajuste_financiero a
                 where a.id_empresa = $1 and a.tipo = 'cargo' and a.estado_liquidacion = 'por_liquidar' and not a.anulado) as cargos,
              (select coalesce(sum(a.monto), 0)
                 from public.ajuste_financiero a
                 where a.id_empresa = $1 and a.tipo = 'abono' and a.estado_liquidacion = 'por_liquidar' and not a.anulado) as abonos`,
      [companyId]);
    const row = r.rows[0]!;
    return {
      paymentsNetCents: numericToCents(row.neto_pagos),
      chargesCents: numericToCents(row.cargos),
      creditsCents: numericToCents(row.abonos),
    };
  }

  async reviews(companyId: string, filter: { ratings?: number[]; sort?: 'fecha' | 'calificacion'; direction?: 'asc' | 'desc' }, page: { limit: number; offset: number }): Promise<{ items: CompanyReview[]; total: number; summary: CompanyReviewSummary }> {
    const ratingsParam = filter.ratings && filter.ratings.length > 0 ? filter.ratings : null;
    const whereList = 'where r.id_empresa = $1 and ($2::int[] is null or rs.calificacion = any($2::int[]))';
    const order = orderClause({ fecha: 'rs.fecha_creacion', calificacion: 'rs.calificacion' }, filter.sort, filter.direction, 'rs.fecha_creacion desc, rs.id_resena', 'rs.fecha_creacion desc, rs.id_resena');

    const [rows, count, summaryRow] = await Promise.all([
      this.query<{
        id_resena: string; id_reserva: string; codigo_reserva: string; calificacion: number; comentario: string | null; etiquetas: string[];
        estado_moderacion: CompanyReview['moderation']; fecha_creacion: Date;
      }>(undefined,
        `select rs.id_resena, r.id_reserva, r.codigo_reserva, rs.calificacion, rs.comentario, rs.estado_moderacion, rs.fecha_creacion,
                array(select re.etiqueta::text from public.resena_etiqueta re where re.id_resena = rs.id_resena order by 1) as etiquetas
           from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
          ${whereList} order by ${order} limit $3 offset $4`, [companyId, ratingsParam, page.limit, page.offset]),
      this.query<{ n: number }>(undefined,
        `select count(*)::int as n from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva ${whereList}`, [companyId, ratingsParam]),
      this.query<{ total: number; promedio: string; e1: number; e2: number; e3: number; e4: number; e5: number }>(undefined,
        `select count(*)::int as total,
                coalesce(round(avg(rs.calificacion)::numeric, 2), 0) as promedio,
                count(*) filter (where rs.calificacion = 1)::int as e1,
                count(*) filter (where rs.calificacion = 2)::int as e2,
                count(*) filter (where rs.calificacion = 3)::int as e3,
                count(*) filter (where rs.calificacion = 4)::int as e4,
                count(*) filter (where rs.calificacion = 5)::int as e5
           from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
          where r.id_empresa = $1 and rs.estado_moderacion <> 'oculta'`, [companyId]),
    ]);

    const s = summaryRow.rows[0]!;
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((x) => ({
        reviewId: x.id_resena, bookingId: x.id_reserva, bookingCode: x.codigo_reserva, rating: x.calificacion, comment: x.comentario,
        tags: x.etiquetas, moderation: x.estado_moderacion, createdAt: x.fecha_creacion,
      })),
      summary: {
        average: Number(s.promedio),
        total: s.total,
        byStars: {
          1: s.e1,
          2: s.e2,
          3: s.e3,
          4: s.e4,
          5: s.e5,
        },
      },
    };
  }
}