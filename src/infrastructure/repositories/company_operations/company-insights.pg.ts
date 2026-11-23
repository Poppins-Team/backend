import type { Pool } from 'pg';
import type {
  CompanyInsightsQueries, CompanyMetrics, CompanyPayment, CompanyReview,
} from '../../../domain/company_operations/repositories/company-insights.js';
import type { Mandato } from '../../../shared/mandate.js';
import { numericACentavos } from '../../db/money-pg.js';
import { RepositorioPg } from '../pg-repository.js';

/** Métricas, pagos y reseñas de la empresa (módulo company_operations, §5.3): vistas cruzadas de solo lectura. */
export const MANDATO: Mandato = 'L';

const ratio = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 10_000) / 10_000);

export class CompanyInsightsPg extends RepositorioPg implements CompanyInsightsQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async metrics(companyId: string, range: { from: Date; to: Date }, toleranceMinutes: number): Promise<CompanyMetrics> {
    const params = [companyId, range.from, range.to];
    const inRange = 'r.id_empresa = $1 and r.fecha_hora >= $2 and r.fecha_hora < $3';
    const [byCategory, money, trend, punctuality, repurchase] = await Promise.all([
      this.consultar<{ id_categoria: string; nombre: string; n: number }>(undefined,
        `select r.id_categoria, c.nombre, count(*)::int as n
           from public.reserva r join public.categoria_servicio c using (id_categoria)
          where ${inRange} and r.estado_reserva = 'completada'
          group by r.id_categoria, c.nombre order by n desc, c.nombre`, params),
      this.consultar<{ bruto: string; neto: string; comision: string; reembolsado: string; pagadas: number }>(undefined,
        `select coalesce(sum(p.monto_cobrado - p.monto_reembolsado), 0) as bruto, coalesce(sum(p.monto_neto), 0) as neto,
                coalesce(sum(p.comision_poppins), 0) as comision, coalesce(sum(p.monto_reembolsado), 0) as reembolsado,
                count(*)::int as pagadas
           from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
          where ${inRange} and p.estado in ('aprobado', 'reembolsado')`, params),
      this.consultar<{ semana: string; promedio: string; n: number }>(undefined,
        `select to_char(date_trunc('week', rs.fecha_creacion), 'YYYY-MM-DD') as semana,
                round(avg(rs.calificacion)::numeric, 2) as promedio, count(*)::int as n
           from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
          where r.id_empresa = $1 and rs.fecha_creacion >= $2 and rs.fecha_creacion < $3 and rs.estado_moderacion <> 'oculta'
          group by 1 order by 1`, params),
      this.consultar<{ medidas: number; puntuales: number }>(undefined,
        `select count(*)::int as medidas,
                count(*) filter (where r.hora_inicio_real <= r.fecha_hora + make_interval(mins => $4))::int as puntuales
           from public.reserva r
          where ${inRange} and r.hora_inicio_real is not null`, [...params, toleranceMinutes]),
      this.consultar<{ hogares: number; recompra: number }>(undefined,
        `select count(*)::int as hogares, count(*) filter (where n >= 2)::int as recompra
           from (select r.id_usuario, count(*) as n from public.reserva r
                  where ${inRange} and r.estado_reserva = 'completada' group by r.id_usuario) h`, params),
    ]);
    const m = money.rows[0]!;
    const grossCents = numericACentavos(m.bruto);
    const p = punctuality.rows[0]!;
    const h = repurchase.rows[0]!;
    return {
      servicesByCategory: byCategory.rows.map((x) => ({ categoryId: x.id_categoria, categoryName: x.nombre, completed: x.n })),
      grossCents, netCents: numericACentavos(m.neto), commissionCents: numericACentavos(m.comision), refundedCents: numericACentavos(m.reembolsado),
      paidBookings: m.pagadas, averageTicketCents: m.pagadas === 0 ? 0 : Math.round(grossCents / m.pagadas),
      ratingTrend: trend.rows.map((x) => ({ weekStart: x.semana, average: Number(x.promedio), reviews: x.n })),
      punctuality: { measured: p.medidas, onTime: p.puntuales, rate: ratio(p.puntuales, p.medidas) },
      repurchase: { households: h.hogares, repeatHouseholds: h.recompra, rate: ratio(h.recompra, h.hogares) },
    };
  }

  async payments(companyId: string, filter: { settlementState?: 'por_liquidar' | 'liquidada' }, page: { limit: number; offset: number }): Promise<{ items: CompanyPayment[]; total: number }> {
    const where = 'where r.id_empresa = $1 and ($2::public.estado_liquidacion is null or p.estado_liquidacion = $2)';
    const [rows, count] = await Promise.all([
      this.consultar<{
        id_pago: string; id_reserva: string; codigo_reserva: string; fecha_hora: Date; estado: string; monto_cobrado: string;
        comision_poppins: string; monto_neto: string; monto_reembolsado: string; estado_liquidacion: CompanyPayment['settlementState'];
        fecha_liquidacion: Date | null; fecha_transaccion: Date | null;
      }>(undefined,
        `select p.id_pago, r.id_reserva, r.codigo_reserva, r.fecha_hora, p.estado, p.monto_cobrado, p.comision_poppins, p.monto_neto,
                p.monto_reembolsado, p.estado_liquidacion, p.fecha_liquidacion, p.fecha_transaccion
           from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
          ${where} order by r.fecha_hora desc, p.id_pago limit $3 offset $4`, [companyId, filter.settlementState ?? null, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined,
        `select count(*)::int as n from public.pago p join public.reserva r on r.id_reserva = p.id_reserva ${where}`, [companyId, filter.settlementState ?? null]),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((x) => ({
        paymentId: x.id_pago, bookingId: x.id_reserva, bookingCode: x.codigo_reserva, bookingDate: x.fecha_hora, state: x.estado,
        chargedCents: numericACentavos(x.monto_cobrado), commissionCents: numericACentavos(x.comision_poppins), netCents: numericACentavos(x.monto_neto),
        refundedCents: numericACentavos(x.monto_reembolsado), settlementState: x.estado_liquidacion, settledAt: x.fecha_liquidacion,
        transactionDate: x.fecha_transaccion,
      })),
    };
  }

  async reviews(companyId: string, page: { limit: number; offset: number }): Promise<{ items: CompanyReview[]; total: number }> {
    const [rows, count] = await Promise.all([
      this.consultar<{
        id_resena: string; id_reserva: string; codigo_reserva: string; calificacion: number; comentario: string | null; etiquetas: string[];
        estado_moderacion: CompanyReview['moderation']; fecha_creacion: Date;
      }>(undefined,
        `select rs.id_resena, r.id_reserva, r.codigo_reserva, rs.calificacion, rs.comentario, rs.estado_moderacion, rs.fecha_creacion,
                array(select re.etiqueta::text from public.resena_etiqueta re where re.id_resena = rs.id_resena order by 1) as etiquetas
           from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
          where r.id_empresa = $1 order by rs.fecha_creacion desc, rs.id_resena limit $2 offset $3`, [companyId, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined,
        'select count(*)::int as n from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva where r.id_empresa = $1', [companyId]),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((x) => ({
        reviewId: x.id_resena, bookingId: x.id_reserva, bookingCode: x.codigo_reserva, rating: x.calificacion, comment: x.comentario,
        tags: x.etiquetas, moderation: x.estado_moderacion, createdAt: x.fecha_creacion,
      })),
    };
  }
}
