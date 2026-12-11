import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { SettlementState } from '../../../domain/payments/repositories/admin-payments.js';
import type {
  Adjustment, AdjustmentFilter, AdjustmentKind, FinancialAdjustments, NewAdjustment,
} from '../../../domain/payments/repositories/adjustments.js';
import type { Mandate } from '../../../shared/mandate.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Ajustes de dinero a empresas (módulo payments, §5.3, BACKEND-3 G8). Nunca borra: anula o liquida. */
export const MANDATE: Mandate = 'LE';

const SELECT = `
  select a.id_ajuste, a.id_empresa, e.nombre_comercial, a.id_reserva, r.codigo_reserva, a.tipo, a.monto, a.motivo, a.id_administrador,
         a.estado_liquidacion, a.fecha_liquidacion, a.anulado, a.fecha_creacion
    from public.ajuste_financiero a
    join public.empresa e on e.id_empresa = a.id_empresa
    left join public.reserva r on r.id_reserva = a.id_reserva`;

interface Row {
  id_ajuste: string; id_empresa: string; nombre_comercial: string; id_reserva: string | null; codigo_reserva: string | null; tipo: AdjustmentKind;
  monto: string; motivo: string; id_administrador: string; estado_liquidacion: SettlementState; fecha_liquidacion: Date | null; anulado: boolean;
  fecha_creacion: Date;
}

const toAdjustment = (r: Row): Adjustment => ({
  adjustmentId: r.id_ajuste, companyId: r.id_empresa, companyName: r.nombre_comercial, bookingId: r.id_reserva, bookingCode: r.codigo_reserva,
  kind: r.tipo, amountCents: numericToCents(r.monto), reason: r.motivo, adminId: r.id_administrador, settlementState: r.estado_liquidacion,
  settledAt: r.fecha_liquidacion, voided: r.anulado, createdAt: r.fecha_creacion,
});

export class FinancialAdjustmentsPg extends PgRepository implements FinancialAdjustments {
  constructor(pool: Pool) {
    super(pool);
  }

  async create(a: NewAdjustment, tx: Transaction): Promise<string> {
    const r = await this.query<{ id_ajuste: string }>(tx,
      `insert into public.ajuste_financiero (id_empresa, id_reserva, tipo, monto, motivo, id_administrador)
       values ($1, $2, $3, $4, $5, $6) returning id_ajuste`,
      [a.companyId, a.bookingId, a.kind, centsToNumeric(a.amountCents), a.reason, a.adminId]);
    return r.rows[0]!.id_ajuste;
  }

  async get(adjustmentId: string, tx?: Transaction): Promise<Adjustment | null> {
    const r = await this.query<Row>(tx, `${SELECT} where a.id_ajuste = $1`, [adjustmentId]);
    return r.rows[0] ? toAdjustment(r.rows[0]) : null;
  }

  async lock(adjustmentId: string, tx: Transaction): Promise<Adjustment | null> {
    const r = await this.query<Row>(tx, `${SELECT} where a.id_ajuste = $1 for update of a`, [adjustmentId]);
    return r.rows[0] ? toAdjustment(r.rows[0]) : null;
  }

  async markVoided(adjustmentId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.ajuste_financiero set anulado = true
        where id_ajuste = $1 and not anulado and estado_liquidacion = 'por_liquidar'`, [adjustmentId]);
    return (r.rowCount ?? 0) > 0;
  }

  async list(filter: AdjustmentFilter, page: { limit: number; offset: number }): Promise<{ items: Adjustment[]; total: number }> {
    const where = `where ($1::uuid is null or a.id_empresa = $1::uuid)
                     and ($2::uuid is null or a.id_reserva = $2::uuid)
                     and ($3::text is null or a.tipo = $3::text)
                     and ($4::public.estado_liquidacion is null or a.estado_liquidacion = $4::public.estado_liquidacion)
                     and ($5::boolean is null or a.anulado = $5::boolean)
                     and ($6::timestamptz is null or a.fecha_creacion >= $6::timestamptz)
                     and ($7::timestamptz is null or a.fecha_creacion < $7::timestamptz)`;
    const params = [
      filter.companyId ?? null, filter.bookingId ?? null, filter.kind ?? null, filter.settlementState ?? null, filter.voided ?? null,
      filter.from ?? null, filter.to ?? null,
    ];
    const [rows, count] = await Promise.all([
      this.query<Row>(undefined, `${SELECT} ${where} order by a.fecha_creacion desc, a.id_ajuste limit $8 offset $9`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.ajuste_financiero a ${where}`, params),
    ]);
    return { items: rows.rows.map(toAdjustment), total: count.rows[0]?.n ?? 0 };
  }

  async bookingCompany(bookingId: string, tx: Transaction): Promise<string | null> {
    const r = await this.query<{ id_empresa: string }>(tx, 'select id_empresa from public.reserva where id_reserva = $1', [bookingId]);
    return r.rows[0]?.id_empresa ?? null;
  }

  async lockPending(companyIds: readonly string[], tx: Transaction): Promise<Adjustment[]> {
    if (companyIds.length === 0) return [];
    const r = await this.query<Row>(tx,
      `${SELECT}
        where a.id_empresa = any($1::uuid[]) and a.estado_liquidacion = 'por_liquidar' and not a.anulado
        order by a.fecha_creacion, a.id_ajuste
        for update of a`, [[...companyIds]]);
    return r.rows.map(toAdjustment);
  }

  async markSettled(adjustmentIds: readonly string[], tx: Transaction): Promise<Date> {
    await this.query(tx,
      `update public.ajuste_financiero set estado_liquidacion = 'liquidada', fecha_liquidacion = now()
        where id_ajuste = any($1::uuid[]) and estado_liquidacion = 'por_liquidar' and not anulado`, [[...adjustmentIds]]);
    // now() es la hora de inicio de la transacción: la misma que quedó en cada fila.
    return (await this.query<{ ahora: Date }>(tx, 'select now() as ahora', [])).rows[0]!.ahora;
  }

  async createdOn(day: string, timeZone: string): Promise<Adjustment[]> {
    const r = await this.query<Row>(undefined,
      `${SELECT}
        where (a.fecha_creacion at time zone $2::text)::date = $1::date
        order by a.fecha_creacion, a.id_ajuste`, [day, timeZone]);
    return r.rows.map(toAdjustment);
  }
}
