import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type {
  AdminPaymentChanges, PaymentState, RefundablePayment, SettlementCandidate, SettlementState,
} from '../../../domain/payments/repositories/admin-payments.js';
import type { Mandate } from '../../../shared/mandate.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Reembolsos y liquidaciones de administración sobre `pago` (módulo payments, §5.3). Nunca borra (RN-17). */
export const MANDATE: Mandate = 'LE';

export class AdminPaymentsPg extends PgRepository implements AdminPaymentChanges {
  constructor(pool: Pool) {
    super(pool);
  }

  async lockForRefund(paymentId: string, tx: Transaction): Promise<RefundablePayment | null> {
    const r = (await this.query<{
      id_reserva: string; estado: PaymentState; monto_cobrado: string; subtotal: string; monto_reembolsado: string; referencia_transaccion: string | null;
      estado_liquidacion: SettlementState; tasa_comision: string | null;
    }>(tx,
      `select p.id_reserva, p.estado, p.monto_cobrado, r.subtotal, p.monto_reembolsado, p.referencia_transaccion, p.estado_liquidacion, e.tasa_comision
         from public.pago p
         join public.reserva r on r.id_reserva = p.id_reserva
         join public.empresa e on e.id_empresa = r.id_empresa
        where p.id_pago = $1
        for update of p`, [paymentId])).rows[0];
    return r ? {
      paymentId, bookingId: r.id_reserva, state: r.estado, chargedCents: numericToCents(r.monto_cobrado), subtotalCents: numericToCents(r.subtotal),
      refundedCents: numericToCents(r.monto_reembolsado), reference: r.referencia_transaccion, settlementState: r.estado_liquidacion,
      commissionRate: r.tasa_comision === null ? null : Number(r.tasa_comision),
    } : null;
  }

  async recordRefund(paymentId: string, x: { amountCents: number; full: boolean; commissionCents: number; netCents: number }, tx: Transaction): Promise<void> {
    // El CHECK de la base (monto_reembolsado <= monto_cobrado) es la segunda barrera.
    await this.query(tx,
      `update public.pago
          set monto_reembolsado = monto_reembolsado + $2, comision_poppins = $4, monto_neto = $5,
              estado = case when $3::boolean then 'reembolsado'::public.estado_pago else estado end
        where id_pago = $1`,
      [paymentId, centsToNumeric(x.amountCents), x.full, centsToNumeric(x.commissionCents), centsToNumeric(x.netCents)]);
  }

  async lockForSettlement(paymentIds: readonly string[], tx: Transaction): Promise<SettlementCandidate[]> {
    const r = await this.query<{
      id_pago: string; estado: PaymentState; estado_liquidacion: SettlementState; estado_reserva: string; id_empresa: string; monto_neto: string;
    }>(tx,
      `select p.id_pago, p.estado, p.estado_liquidacion, r.estado_reserva::text as estado_reserva, r.id_empresa, p.monto_neto
         from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
        where p.id_pago = any($1::uuid[])
        order by p.id_pago
        for update of p`, [[...paymentIds]]);
    return r.rows.map((x) => ({
      paymentId: x.id_pago, state: x.estado, settlementState: x.estado_liquidacion, bookingState: x.estado_reserva, companyId: x.id_empresa,
      netCents: numericToCents(x.monto_neto),
    }));
  }

  async markSettled(paymentIds: readonly string[], tx: Transaction): Promise<void> {
    await this.query(tx,
      `update public.pago set estado_liquidacion = 'liquidada', fecha_liquidacion = now()
        where id_pago = any($1::uuid[]) and estado_liquidacion = 'por_liquidar'`, [[...paymentIds]]);
  }
}
