import type { Pool } from 'pg';
import type { CountRow, IncomeReport, IncomeRow, RatingTrendRow, ReportQueries } from '../../../domain/reports/repositories/report-queries.js';
import type { Mandate } from '../../../shared/mandate.js';
import { numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Reportes del administrador (módulo reports, §5.3): vistas cruzadas de solo lectura. */
export const MANDATE: Mandate = 'L';

interface IncomeSqlRow {
  clave: string; pagos: number; bruto: string; reembolsado: string; comision: string; neto: string;
}

const toIncome = (r: IncomeSqlRow): IncomeRow => ({
  key: r.clave, payments: r.pagos, grossCents: numericToCents(r.bruto), refundedCents: numericToCents(r.reembolsado),
  commissionCents: numericToCents(r.comision), netCents: numericToCents(r.neto),
});

const SUMS = `count(*)::int as pagos, coalesce(sum(p.monto_cobrado), 0)::numeric(14,2) as bruto,
  coalesce(sum(p.monto_reembolsado), 0)::numeric(14,2) as reembolsado, coalesce(sum(p.comision_poppins), 0)::numeric(14,2) as comision,
  coalesce(sum(p.monto_neto), 0)::numeric(14,2) as neto`;
const CHARGED = `from public.pago p
  join public.reserva r on r.id_reserva = p.id_reserva
 where p.estado in ('aprobado', 'reembolsado') and p.fecha_transaccion >= $1 and p.fecha_transaccion < $2`;

export class ReportQueriesPg extends PgRepository implements ReportQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async income(from: Date, to: Date): Promise<IncomeReport> {
    const [byCategory, byMethod, totals, adjustments] = await Promise.all([
      this.query<IncomeSqlRow>(undefined, `select r.categoria_nombre as clave, ${SUMS} ${CHARGED} group by r.categoria_nombre order by r.categoria_nombre`, [from, to]),
      this.query<IncomeSqlRow>(undefined, `select p.metodo_pago::text as clave, ${SUMS} ${CHARGED} group by p.metodo_pago order by 1`, [from, to]),
      this.query<IncomeSqlRow>(undefined, `select 'total' as clave, ${SUMS} ${CHARGED}`, [from, to]),
      // BACKEND-3 G8: ajustes sin anular creados en el rango, aparte de los cobros.
      this.query<{ tipo: string; n: number; monto: string }>(undefined,
        `select a.tipo, count(*)::int as n, coalesce(sum(a.monto), 0)::numeric(14,2) as monto
           from public.ajuste_financiero a
          where not a.anulado and a.fecha_creacion >= $1 and a.fecha_creacion < $2
          group by a.tipo`, [from, to]),
    ]);
    const { key: _key, ...sum } = toIncome(totals.rows[0]!);
    const ofKind = (kind: string) => {
      const row = adjustments.rows.find((x) => x.tipo === kind);
      return { count: row?.n ?? 0, amountCents: row ? numericToCents(row.monto) : 0 };
    };
    return {
      byCategory: byCategory.rows.map(toIncome), byMethod: byMethod.rows.map(toIncome), totals: sum,
      adjustments: { charges: ofKind('cargo'), credits: ofKind('abono') },
    };
  }

  async bookingsByState(from: Date, to: Date): Promise<CountRow[]> {
    const r = await this.query<{ estado: string; n: number }>(undefined,
      `select r.estado_reserva::text as estado, count(*)::int as n from public.reserva r
        where r.fecha_creacion >= $1 and r.fecha_creacion < $2 group by r.estado_reserva order by r.estado_reserva`, [from, to]);
    return r.rows.map((x) => ({ key: x.estado, count: x.n }));
  }

  async ratingTrend(from: Date, to: Date, timeZone: string): Promise<RatingTrendRow[]> {
    const r = await this.query<{ periodo: string; n: number; promedio: string }>(undefined,
      `select to_char(rs.fecha_creacion at time zone $3::text, 'YYYY-MM') as periodo, count(*)::int as n, round(avg(rs.calificacion), 2)::text as promedio
         from public.resena rs
        where rs.estado_moderacion <> 'oculta' and rs.fecha_creacion >= $1 and rs.fecha_creacion < $2
        group by 1 order by 1`, [from, to, timeZone]);
    return r.rows.map((x) => ({ period: x.periodo, reviews: x.n, average: Number(x.promedio) }));
  }

  async companiesByState(from: Date, to: Date): Promise<CountRow[]> {
    const r = await this.query<{ estado: string; n: number }>(undefined,
      `select e.estado_operativo::text as estado, count(*)::int as n from public.empresa e
        where e.fecha_creacion >= $1 and e.fecha_creacion < $2 group by e.estado_operativo order by e.estado_operativo`, [from, to]);
    return r.rows.map((x) => ({ key: x.estado, count: x.n }));
  }
}
