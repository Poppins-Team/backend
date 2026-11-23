import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type {
  AdminPaymentChanges, PaymentState, RefundablePayment, SettlementCandidate, SettlementState,
} from '../../../domain/payments/repositories/admin-payments.js';
import type { Mandato } from '../../../shared/mandate.js';
import { centavosANumeric, numericACentavos } from '../../db/money-pg.js';
import { RepositorioPg } from '../pg-repository.js';

/** Reembolsos y liquidaciones de administración sobre `pago` (módulo payments, §5.3). Nunca borra (RN-17). */
export const MANDATO: Mandato = 'LE';

export class AdminPaymentsPg extends RepositorioPg implements AdminPaymentChanges {
  constructor(pool: Pool) {
    super(pool);
  }

  async lockForRefund(paymentId: string, tx: Transaccion): Promise<RefundablePayment | null> {
    const r = (await this.consultar<{
      id_reserva: string; estado: PaymentState; monto_cobrado: string; monto_reembolsado: string; referencia_transaccion: string | null;
    }>(tx,
      'select id_reserva, estado, monto_cobrado, monto_reembolsado, referencia_transaccion from public.pago where id_pago = $1 for update', [paymentId])).rows[0];
    return r ? {
      paymentId, bookingId: r.id_reserva, state: r.estado, chargedCents: numericACentavos(r.monto_cobrado),
      refundedCents: numericACentavos(r.monto_reembolsado), reference: r.referencia_transaccion,
    } : null;
  }

  async recordRefund(paymentId: string, amountCents: number, full: boolean, tx: Transaccion): Promise<void> {
    // El CHECK de la base (monto_reembolsado <= monto_cobrado) es la segunda barrera.
    await this.consultar(tx,
      `update public.pago
          set monto_reembolsado = monto_reembolsado + $2,
              estado = case when $3::boolean then 'reembolsado'::public.estado_pago else estado end
        where id_pago = $1`, [paymentId, centavosANumeric(amountCents), full]);
  }

  async lockForSettlement(paymentIds: readonly string[], tx: Transaccion): Promise<SettlementCandidate[]> {
    const r = await this.consultar<{ id_pago: string; estado: PaymentState; estado_liquidacion: SettlementState; estado_reserva: string }>(tx,
      `select p.id_pago, p.estado, p.estado_liquidacion, r.estado_reserva::text as estado_reserva
         from public.pago p join public.reserva r on r.id_reserva = p.id_reserva
        where p.id_pago = any($1::uuid[])
        order by p.id_pago
        for update of p`, [[...paymentIds]]);
    return r.rows.map((x) => ({ paymentId: x.id_pago, state: x.estado, settlementState: x.estado_liquidacion, bookingState: x.estado_reserva }));
  }

  async markSettled(paymentIds: readonly string[], tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      `update public.pago set estado_liquidacion = 'liquidada', fecha_liquidacion = now()
        where id_pago = any($1::uuid[]) and estado_liquidacion = 'por_liquidar'`, [[...paymentIds]]);
  }
}
