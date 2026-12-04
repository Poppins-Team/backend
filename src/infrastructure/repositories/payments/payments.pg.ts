import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { PaymentMethodType } from '../../../domain/payments/repositories/payment-methods.js';
import type { AttemptResult, PaymentAttempt, Payments, PaymentView, RefundTargets } from '../../../domain/payments/repositories/payments.js';
import type { Mandate } from '../../../shared/mandate.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** `pago` e `interno.intento_pago` (módulo payments, §5.3). */
export const MANDATE: Mandate = 'LE';

interface AttemptRow {
  id: string;
  id_reserva: string;
  id_usuario: string;
  referencia_transaccion: string;
  clave_idempotencia: string;
  resultado: AttemptResult;
  motivo: string | null;
  fecha_creacion: Date;
}

const ATTEMPT_COLUMNS = 'id, id_reserva, id_usuario, referencia_transaccion, clave_idempotencia, resultado, motivo, fecha_creacion';
const toAttempt = (r: AttemptRow): PaymentAttempt => ({
  attemptId: r.id, bookingId: r.id_reserva, householdId: r.id_usuario, reference: r.referencia_transaccion,
  idempotencyKey: r.clave_idempotencia, result: r.resultado, reason: r.motivo, createdAt: r.fecha_creacion,
});

export class PaymentsPg extends PgRepository implements Payments, RefundTargets {
  constructor(pool: Pool) {
    super(pool);
  }

  async chargeOf(bookingId: string): Promise<{ reference: string; chargedCents: number } | null> {
    const r = (await this.query<{ referencia_transaccion: string; monto_cobrado: string }>(undefined,
      `select referencia_transaccion, monto_cobrado from public.pago
        where id_reserva = $1 and estado in ('aprobado', 'reembolsado') and referencia_transaccion is not null`, [bookingId])).rows[0];
    return r ? { reference: r.referencia_transaccion, chargedCents: numericToCents(r.monto_cobrado) } : null;
  }

  async countAttempts(bookingId: string, tx?: Transaction): Promise<number> {
    const r = await this.query<{ n: number }>(tx, 'select count(*)::int as n from interno.intento_pago where id_reserva = $1', [bookingId]);
    return r.rows[0]?.n ?? 0;
  }

  async countHouseholdAttemptsSince(householdId: string, since: Date, tx?: Transaction): Promise<number> {
    const r = await this.query<{ n: number }>(tx,
      'select count(*)::int as n from interno.intento_pago where id_usuario = $1 and fecha_creacion >= $2', [householdId, since]);
    return r.rows[0]?.n ?? 0;
  }

  async findAttemptByKey(householdId: string, key: string): Promise<PaymentAttempt | null> {
    const r = await this.query<AttemptRow>(undefined,
      `select ${ATTEMPT_COLUMNS} from interno.intento_pago where id_usuario = $1 and clave_idempotencia = $2`, [householdId, key]);
    return r.rows[0] ? toAttempt(r.rows[0]) : null;
  }

  async findAttemptByReference(reference: string, tx?: Transaction): Promise<PaymentAttempt | null> {
    // `for update` dentro de una transacción: dos notificaciones de la misma referencia se procesan de a una.
    const r = await this.query<AttemptRow>(tx,
      `select ${ATTEMPT_COLUMNS} from interno.intento_pago where referencia_transaccion = $1${tx ? ' for update' : ''}`, [reference]);
    return r.rows[0] ? toAttempt(r.rows[0]) : null;
  }

  async pendingAttempts(bookingId: string, tx?: Transaction): Promise<PaymentAttempt[]> {
    const r = await this.query<AttemptRow>(tx,
      `select ${ATTEMPT_COLUMNS} from interno.intento_pago where id_reserva = $1 and resultado in ('pendiente', 'sin_respuesta')
        order by fecha_creacion, id`, [bookingId]);
    return r.rows.map(toAttempt);
  }

  async listAttempts(bookingId: string): Promise<PaymentAttempt[]> {
    const r = await this.query<AttemptRow>(undefined,
      `select ${ATTEMPT_COLUMNS} from interno.intento_pago where id_reserva = $1 order by fecha_creacion, id`, [bookingId]);
    return r.rows.map(toAttempt);
  }

  async insertAttempt(a: { bookingId: string; householdId: string; reference: string; idempotencyKey: string }, tx: Transaction): Promise<void> {
    await this.query(tx,
      `insert into interno.intento_pago (id_reserva, id_usuario, referencia_transaccion, clave_idempotencia)
       values ($1, $2, $3, $4)`, [a.bookingId, a.householdId, a.reference, a.idempotencyKey]);
  }

  async setAttemptResult(reference: string, result: AttemptResult, reason: string | null, tx: Transaction): Promise<void> {
    await this.query(tx, 'update interno.intento_pago set resultado = $2, motivo = $3 where referencia_transaccion = $1', [reference, result, reason]);
  }

  async upsertPendingPayment(p: { bookingId: string; amountCents: number; methodType: PaymentMethodType; methodId: string | null; reference: string }, tx: Transaction): Promise<void> {
    await this.query(tx,
      `insert into public.pago (id_reserva, id_metodo_pago, monto_cobrado, metodo_pago, referencia_transaccion, estado)
       values ($1, $2, $3, $4::public.metodo_pago_tipo, $5, 'pendiente')
       on conflict (id_reserva) do update
          set id_metodo_pago = excluded.id_metodo_pago, monto_cobrado = excluded.monto_cobrado, metodo_pago = excluded.metodo_pago,
              referencia_transaccion = excluded.referencia_transaccion, estado = 'pendiente'
        where public.pago.estado in ('pendiente', 'rechazado')`,
      [p.bookingId, p.methodId, centsToNumeric(p.amountCents), p.methodType, p.reference]);
  }

  async approvePayment(bookingId: string, p: { reference: string; transactionDate: Date; commissionCents: number; netCents: number }, tx: Transaction): Promise<void> {
    await this.query(tx,
      `update public.pago
          set estado = 'aprobado', referencia_transaccion = $2, fecha_transaccion = $3, comision_poppins = $4, monto_neto = $5
        where id_reserva = $1`,
      [bookingId, p.reference, p.transactionDate, centsToNumeric(p.commissionCents), centsToNumeric(p.netCents)]);
  }

  async rejectPayment(bookingId: string, tx: Transaction): Promise<void> {
    await this.query(tx, "update public.pago set estado = 'rechazado' where id_reserva = $1 and estado = 'pendiente'", [bookingId]);
  }

  async countRejectedAttempts(bookingId: string, tx: Transaction): Promise<number> {
    const r = await this.query<{ n: number }>(tx,
      "select count(*)::int as n from interno.intento_pago where id_reserva = $1 and resultado = 'rechazado'", [bookingId]);
    return r.rows[0]?.n ?? 0;
  }

  async getPayment(bookingId: string): Promise<PaymentView | null> {
    const row = (await this.query<{ estado: PaymentView['state']; monto_cobrado: string; metodo_pago: PaymentMethodType; fecha_transaccion: Date | null; monto_reembolsado: string }>(undefined,
      'select estado, monto_cobrado, metodo_pago, fecha_transaccion, monto_reembolsado from public.pago where id_reserva = $1', [bookingId])).rows[0];
    return row ? {
      state: row.estado, chargedCents: numericToCents(row.monto_cobrado), methodType: row.metodo_pago,
      transactionDate: row.fecha_transaccion, refundedCents: numericToCents(row.monto_reembolsado),
    } : null;
  }

  async commissionRate(bookingId: string, tx?: Transaction): Promise<number | null> {
    const row = (await this.query<{ tasa_comision: string | null }>(tx,
      'select e.tasa_comision from public.reserva r join public.empresa e on e.id_empresa = r.id_empresa where r.id_reserva = $1', [bookingId])).rows[0];
    return row?.tasa_comision === null || row?.tasa_comision === undefined ? null : Number(row.tasa_comision);
  }

  async approvedCharge(bookingId: string, tx?: Transaction): Promise<{ chargedCents: number; subtotalCents: number } | null> {
    const row = (await this.query<{ monto_cobrado: string; subtotal: string }>(tx,
      `select p.monto_cobrado, r.subtotal from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
        where p.id_reserva = $1 and p.estado = 'aprobado'`, [bookingId])).rows[0];
    return row ? { chargedCents: numericToCents(row.monto_cobrado), subtotalCents: numericToCents(row.subtotal) } : null;
  }

  async settleCancellation(bookingId: string, s: { commissionCents: number; netCents: number; refundCents: number; fullRefund: boolean }, tx: Transaction): Promise<void> {
    // RN-17: el pago nunca se borra; queda aprobado con lo reembolsado (o `reembolsado` si se devuelve todo).
    await this.query(tx,
      `update public.pago
          set comision_poppins = $2, monto_neto = $3, monto_reembolsado = $4,
              estado = case when $5 then 'reembolsado'::public.estado_pago else estado end
        where id_reserva = $1 and estado = 'aprobado'`,
      [bookingId, centsToNumeric(s.commissionCents), centsToNumeric(s.netCents), centsToNumeric(s.refundCents), s.fullRefund]);
  }
}
