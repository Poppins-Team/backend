import type { SettingsProvider } from '../administration/contract.js';
import type { Payments } from '../../domain/payments/repositories/payments.js';
import { commissionOf } from '../../shared/money.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CancellationSettlement } from './contract.js';

export interface CancellationSettlementDeps {
  payments: Pick<Payments, 'approvedCharge' | 'commissionRate' | 'settleCancellation'>;
  enqueue: EnqueueEvent;
  /** D-26: la comisión por defecto (porcentaje) sale de los parámetros generales si la empresa no tiene una propia. */
  settings: SettingsProvider;
}

/**
 * Liquidación de una cancelación (§7.4): la comisión y el neto se recalculan **sobre lo retenido** con la tasa de la
 * empresa (la comisión sobre la parte del subtotal sin ITBIS que contiene lo retenido, DC-2), y el resto queda como `monto_reembolsado`. El reembolso ante la pasarela lo hace el worker con el evento
 * `reembolso_requerido` (CP7.2).
 */
export function createCancellationSettlement(deps: CancellationSettlementDeps): CancellationSettlement {
  return {
    approvedCharge: (bookingId, tx) => deps.payments.approvedCharge(bookingId, tx),

    async settle(bookingId, retainedCents, tx) {
      const charge = await deps.payments.approvedCharge(bookingId, tx);
      if (!charge) return { refundCents: 0 };
      const rate = (await deps.payments.commissionRate(bookingId, tx)) ?? (await deps.settings.current()).defaultCommission;
      const commissionCents = commissionOf(retainedCents, charge.chargedCents, charge.subtotalCents, rate);
      const refundCents = charge.chargedCents - retainedCents;
      await deps.payments.settleCancellation(bookingId, {
        commissionCents, netCents: retainedCents - commissionCents, refundCents, fullRefund: retainedCents === 0,
      }, tx);
      if (refundCents > 0) {
        await deps.enqueue({ eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: bookingId, payload: { montoCentavos: refundCents } }, tx);
      }
      return { refundCents };
    },
  };
}
