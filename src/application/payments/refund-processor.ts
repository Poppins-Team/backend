import type { PasarelaPago } from '../../domain/payments/payment-gateway.js';
import type { RefundTargets } from '../../domain/payments/repositories/payments.js';
import { Conflicto } from '../../shared/errors.js';
import type { EventHandler } from '../audit/contract.js';

/**
 * Reembolsos pendientes ante la pasarela (CP7.2, D-28): cada `reembolso_requerido` devuelve el monto indicado (o el
 * cobro completo si el evento no lo trae, como el pago aprobado tarde de una reserva ya cancelada). La referencia del
 * reembolso es el id del evento: si el worker reintenta, la pasarela no devuelve dos veces. Si la pasarela lo
 * rechaza o no responde, lanza: el evento se reintenta y, agotado, aparece en `GET /admin/reembolsos/pendientes`.
 * `monto_reembolsado` ya quedó asentado al cancelar (§7.4); aquí solo se mueve el dinero.
 */
export function createRefundProcessor(deps: { payments: RefundTargets; gateway: Pick<PasarelaPago, 'reembolsar'> }): EventHandler {
  return async (e) => {
    if (e.eventType !== 'reembolso_requerido' || e.aggregate !== 'reserva') return;
    const charge = await deps.payments.chargeOf(e.aggregateId);
    if (!charge) return;
    const requested = typeof e.payload.montoCentavos === 'number' ? e.payload.montoCentavos : charge.chargedCents;
    const amount = Math.min(requested, charge.chargedCents);
    if (amount <= 0) return;
    const r = await deps.gateway.reembolsar({ referencia: charge.reference, referenciaReembolso: `RQ-${e.eventId}`, monto: amount });
    if (r.resultado !== 'aprobado') throw new Conflicto('La pasarela rechazó el reembolso', 'reembolso_rechazado');
  };
}
