import type { Pool } from 'pg';
import type { HouseholdPayment, PaymentHistoryQueries } from '../../../domain/payments/repositories/payment-history.js';
import type { PaymentMethodType } from '../../../domain/payments/repositories/payment-methods.js';
import type { Mandate } from '../../../shared/mandate.js';
import type { FieldCipher } from '../../db/field-cipher.js';
import { numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';
import { LAST_DIGITS_CONTEXT } from './payment-methods.pg.js';

/** Historial de pagos del hogar (módulo payments, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

interface Row {
  id_pago: string; id_reserva: string; codigo_reserva: string; estado: HouseholdPayment['state']; monto_cobrado: string;
  monto_reembolsado: string; metodo_pago: PaymentMethodType; ultimos_digitos: string | null; marca: HouseholdPayment['brand']; fecha_transaccion: Date | null; fecha_creacion: Date;
  id_empresa: string; nombre_comercial: string;
}

export class PaymentHistoryPg extends PgRepository implements PaymentHistoryQueries {
  constructor(pool: Pool, private readonly cipher: FieldCipher) {
    super(pool);
  }

  async listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: HouseholdPayment[]; total: number }> {
    const [rows, count] = await Promise.all([
      this.query<Row>(undefined,
        `select p.id_pago, p.id_reserva, r.codigo_reserva, p.estado, p.monto_cobrado, p.monto_reembolsado, p.metodo_pago,
                m.ultimos_digitos, m.marca, p.fecha_transaccion, p.fecha_creacion, r.id_empresa, e.nombre_comercial
           from public.pago p
           join public.reserva r on r.id_reserva = p.id_reserva
           join public.empresa e on e.id_empresa = r.id_empresa
           left join public.metodo_pago m on m.id_metodo_pago = p.id_metodo_pago
          where r.id_usuario = $1
          order by p.fecha_creacion desc, p.id_pago
          limit $2 offset $3`, [householdId, page.limit, page.offset]),
      this.query<{ n: number }>(undefined,
        'select count(*)::int as n from public.pago p join public.reserva r on r.id_reserva = p.id_reserva where r.id_usuario = $1', [householdId]),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((r) => ({
        paymentId: r.id_pago, bookingId: r.id_reserva, bookingCode: r.codigo_reserva, state: r.estado,
        chargedCents: numericToCents(r.monto_cobrado), refundedCents: numericToCents(r.monto_reembolsado), methodType: r.metodo_pago,
        lastDigits: r.ultimos_digitos === null ? null : this.cipher.decrypt(r.ultimos_digitos, LAST_DIGITS_CONTEXT), brand: r.marca,
        transactionDate: r.fecha_transaccion, createdAt: r.fecha_creacion,
        company: { companyId: r.id_empresa, tradeName: r.nombre_comercial },
      })),
    };
  }
}
