import type { Pool } from 'pg';
import type { CountRow, IncomeReport, IncomeRow, RatingTrendRow, ReportQueries } from '../../../domain/reports/repositories/report-queries.js';
import type { Mandato } from '../../../shared/mandate.js';
import { numericACentavos } from '../../db/money-pg.js';
import { RepositorioPg } from '../pg-repository.js';

/** Reportes del administrador (módulo reports, §5.3): vistas cruzadas de solo lectura. */
export const MANDATO: Mandato = 'L';

interface IncomeSqlRow {
  clave: string; pagos: number; bruto: string; reembolsado: string; comision: string; neto: string;
}

const toIncome = (r: IncomeSqlRow): IncomeRow => ({
  key: r.clave, payments: r.pagos, grossCents: numericACentavos(r.bruto), refundedCents: numericACentavos(r.reembolsado),
  commissionCents: numericACentavos(r.comision), netCents: numericACentavos(r.neto),
});

const SUMS = `count(*)::int as pagos, coalesce(sum(p.monto_cobrado), 0)::numeric(14,2) as bruto,
  coalesce(sum(p.monto_reembolsado), 0)::numeric(14,2) as reembolsado, coalesce(sum(p.comision_poppins), 0)::numeric(14,2) as comision,
  coalesce(sum(p.monto_neto), 0)::numeric(14,2) as neto`;
const CHARGED = `from public.pago p
  join public.reserva r on r.id_reserva = p.id_reserva
  join public.categoria_servicio c on c.id_categoria = r.id_categoria
 where p.estado in ('aprobado', 'reembolsado') and p.fecha_transaccion >= $1 and p.fecha_transaccion < $2`;

export class ReportQueriesPg extends RepositorioPg implements ReportQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async income(from: Date, to: Date): Promise<IncomeReport> {
    const [byCategory, byMethod, totals] = await Promise.all([
      this.consultar<IncomeSqlRow>(undefined, `select c.nombre as clave, ${SUMS} ${CHARGED} group by c.nombre order by c.nombre`, [from, to]),
      this.consultar<IncomeSqlRow>(undefined, `select p.metodo_pago::text as clave, ${SUMS} ${CHARGED} group by p.metodo_pago order by 1`, [from, to]),
      this.consultar<IncomeSqlRow>(undefined, `select 'total' as clave, ${SUMS} ${CHARGED}`, [from, to]),
    ]);
    const { key: _key, ...sum } = toIncome(totals.rows[0]!);
    return { byCategory: byCategory.rows.map(toIncome), byMethod: byMethod.rows.map(toIncome), totals: sum };
  }

  async bookingsByState(from: Date, to: Date): Promise<CountRow[]> {
    const r = await this.consultar<{ estado: string; n: number }>(undefined,
      `select r.estado_reserva::text as estado, count(*)::int as n from public.reserva r
        where r.fecha_creacion >= $1 and r.fecha_creacion < $2 group by r.estado_reserva order by r.estado_reserva`, [from, to]);
    return r.rows.map((x) => ({ key: x.estado, count: x.n }));
  }

  async ratingTrend(from: Date, to: Date, timeZone: string): Promise<RatingTrendRow[]> {
    const r = await this.consultar<{ periodo: string; n: number; promedio: string }>(undefined,
      `select to_char(rs.fecha_creacion at time zone $3::text, 'YYYY-MM') as periodo, count(*)::int as n, round(avg(rs.calificacion), 2)::text as promedio
         from public.resena rs
        where rs.estado_moderacion <> 'oculta' and rs.fecha_creacion >= $1 and rs.fecha_creacion < $2
        group by 1 order by 1`, [from, to, timeZone]);
    return r.rows.map((x) => ({ period: x.periodo, reviews: x.n, average: Number(x.promedio) }));
  }

  async companiesByState(from: Date, to: Date): Promise<CountRow[]> {
    const r = await this.consultar<{ estado: string; n: number }>(undefined,
      `select e.estado_operativo::text as estado, count(*)::int as n from public.empresa e
        where e.fecha_creacion >= $1 and e.fecha_creacion < $2 group by e.estado_operativo order by e.estado_operativo`, [from, to]);
    return r.rows.map((x) => ({ key: x.estado, count: x.n }));
  }
}
