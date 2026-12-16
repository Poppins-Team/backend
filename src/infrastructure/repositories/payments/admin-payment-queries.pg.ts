import type { Pool } from 'pg';
import type {
  AdminPaymentDetail, AdminPaymentFilter, AdminPaymentQueries, AdminPaymentSummary, PaymentState, PendingRefund, ReconciliationRow, SettlementState,
} from '../../../domain/payments/repositories/admin-payments.js';
import type { PaymentMethodType } from '../../../domain/payments/repositories/payment-methods.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';
import { INCOME_SUMS, INCOME_STATES } from '../income-sql.js';

/** Pagos, intentos y reembolsos pendientes para el administrador (módulo payments, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

const SUMMARY = `
  select p.id_pago, p.id_reserva, r.codigo_reserva, e.id_empresa, e.nombre_comercial, p.estado, p.estado_liquidacion, p.metodo_pago,
         p.monto_cobrado, p.comision_poppins, p.monto_neto, p.monto_reembolsado, p.fecha_transaccion, p.fecha_creacion
    from public.pago p
    join public.reserva r on r.id_reserva = p.id_reserva
    join public.empresa e on e.id_empresa = r.id_empresa`;

interface Row {
  id_pago: string; id_reserva: string; codigo_reserva: string; id_empresa: string; nombre_comercial: string; estado: PaymentState;
  estado_liquidacion: SettlementState; metodo_pago: PaymentMethodType; monto_cobrado: string; comision_poppins: string; monto_neto: string;
  monto_reembolsado: string; fecha_transaccion: Date | null; fecha_creacion: Date;
}

const toSummary = (r: Row): AdminPaymentSummary => ({
  paymentId: r.id_pago, bookingId: r.id_reserva, bookingCode: r.codigo_reserva, companyId: r.id_empresa, companyName: r.nombre_comercial,
  state: r.estado, settlementState: r.estado_liquidacion, methodType: r.metodo_pago, chargedCents: numericToCents(r.monto_cobrado),
  commissionCents: numericToCents(r.comision_poppins), netCents: numericToCents(r.monto_neto), refundedCents: numericToCents(r.monto_reembolsado),
  transactionDate: r.fecha_transaccion, createdAt: r.fecha_creacion,
});

interface SummaryRow {
  pagos: number; bruto: string; reembolsado: string; comision: string; neto: string;
}

const toSummaryTotals = (r: SummaryRow): { grossCents: number; commissionCents: number; netCents: number; refundedCents: number; count: number } => ({
  grossCents: numericToCents(r.bruto),
  commissionCents: numericToCents(r.comision),
  netCents: numericToCents(r.neto),
  refundedCents: numericToCents(r.reembolsado),
  count: r.pagos,
});

export class AdminPaymentQueriesPg extends PgRepository implements AdminPaymentQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(filter: AdminPaymentFilter, page: { limit: number; offset: number }): Promise<{ items: AdminPaymentSummary[]; total: number; summary: { grossCents: number; commissionCents: number; netCents: number; refundedCents: number; count: number } }> {
    // El rango se aplica a la fecha de creación del pago (siempre existe; la de transacción no en un pendiente).
    const where = `where ($1::public.estado_pago is null or p.estado = $1::public.estado_pago)
                     and ($2::timestamptz is null or p.fecha_creacion >= $2::timestamptz)
                     and ($3::timestamptz is null or p.fecha_creacion < $3::timestamptz)
                     and ($4::uuid is null or r.id_empresa = $4::uuid)
                     and ($5::public.estado_liquidacion is null or p.estado_liquidacion = $5::public.estado_liquidacion)
                     and ($6::text is null or upper(r.codigo_reserva) = upper($6::text))`;
    const params = [filter.state ?? null, filter.from ?? null, filter.to ?? null, filter.companyId ?? null, filter.settlementState ?? null, filter.bookingCode ?? null];
    const order = orderClause({ transactionDate: 'p.fecha_transaccion', amount: 'p.monto_cobrado' }, filter.sort, filter.direction,
      'p.fecha_creacion desc, p.id_pago', 'p.id_pago');
    const [rows, count, summaryRow] = await Promise.all([
      this.query<Row>(undefined, `${SUMMARY} ${where} order by ${order} limit $7 offset $8`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.pago p join public.reserva r on r.id_reserva = p.id_reserva ${where}`, params),
      this.query<SummaryRow>(undefined, `select ${INCOME_SUMS} from public.pago p join public.reserva r on r.id_reserva = p.id_reserva ${where} and ${INCOME_STATES}`, params),
    ]);
    return { items: rows.rows.map(toSummary), total: count.rows[0]?.n ?? 0, summary: toSummaryTotals(summaryRow.rows[0] ?? { pagos: 0, bruto: '0', reembolsado: '0', comision: '0', neto: '0' }) };
  }

  async detail(paymentId: string): Promise<AdminPaymentDetail | null> {
    const row = (await this.query<Row & { referencia_transaccion: string | null; estado_reserva: string; fecha_liquidacion: Date | null }>(undefined,
      `select x.*, p.referencia_transaccion, r.estado_reserva::text as estado_reserva, p.fecha_liquidacion
         from (${SUMMARY} where p.id_pago = $1) x
         join public.pago p on p.id_pago = x.id_pago
         join public.reserva r on r.id_reserva = x.id_reserva`, [paymentId])).rows[0];
    if (!row) return null;
    const attempts = await this.query<{ referencia_transaccion: string | null; resultado: string; motivo: string | null; fecha_creacion: Date }>(undefined,
      `select referencia_transaccion, resultado, motivo, fecha_creacion from interno.intento_pago
        where id_reserva = $1 order by fecha_creacion, id`, [row.id_reserva]);
    return {
      ...toSummary(row), reference: row.referencia_transaccion, bookingState: row.estado_reserva, settledAt: row.fecha_liquidacion,
      attempts: attempts.rows.map((a) => ({ reference: a.referencia_transaccion, result: a.resultado, reason: a.motivo, createdAt: a.fecha_creacion })),
    };
  }

  async pendingRefunds(page: { limit: number; offset: number }): Promise<{ items: PendingRefund[]; total: number }> {
    const where = "where o.tipo_evento = 'reembolso_requerido' and o.estado <> 'publicado'";
    const [rows, count] = await Promise.all([
      this.query<{
        id: string; id_agregado: string; codigo_reserva: string | null; id_pago: string | null; monto: string | null; estado: string; intentos: number;
        ultimo_error: string | null; fecha_creacion: Date;
      }>(undefined,
        `select o.id, o.id_agregado, r.codigo_reserva, p.id_pago, o.payload->>'montoCentavos' as monto, o.estado, o.intentos, o.ultimo_error, o.fecha_creacion
           from interno.outbox o
           left join public.reserva r on r.id_reserva = o.id_agregado
           left join public.pago p on p.id_reserva = o.id_agregado
          ${where}
          order by o.fecha_creacion, o.id limit $1 offset $2`, [page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from interno.outbox o ${where}`, []),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((x) => ({
        eventId: x.id, bookingId: x.id_agregado, bookingCode: x.codigo_reserva ?? '', paymentId: x.id_pago, amountCents: Number(x.monto ?? 0),
        eventState: x.estado, tries: x.intentos, lastError: x.ultimo_error, createdAt: x.fecha_creacion,
      })),
    };
  }

  async forReconciliation(day: string, timeZone: string, limit: number): Promise<ReconciliationRow[]> {
    const r = await this.query<{ id_pago: string; codigo_reserva: string; referencia_transaccion: string | null; estado: PaymentState; monto_cobrado: string }>(undefined,
      `select p.id_pago, r.codigo_reserva, p.referencia_transaccion, p.estado, p.monto_cobrado
         from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
        where p.estado in ('aprobado', 'reembolsado')
          and (p.fecha_transaccion at time zone $2::text)::date = $1::date
        order by p.fecha_transaccion, p.id_pago
        limit $3`, [day, timeZone, limit]);
    return r.rows.map((x) => ({
      paymentId: x.id_pago, bookingCode: x.codigo_reserva, reference: x.referencia_transaccion, state: x.estado, chargedCents: numericToCents(x.monto_cobrado),
    }));
  }
}
