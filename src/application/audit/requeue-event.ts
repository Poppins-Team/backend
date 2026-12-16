import type { OutboxRequeue } from '../../domain/audit/repositories/outbox.js';
import type { RequeueEvent } from './contract.js';

/** BE-017: el módulo `audit` (dueño de la outbox) vuelve a encolar un evento agotado; otros módulos lo usan por este contrato. */
export function createRequeueEvent(deps: { outbox: OutboxRequeue }): RequeueEvent {
  return (eventId, eventType, tx) => deps.outbox.requeueExhausted(eventId, eventType, tx);
}
