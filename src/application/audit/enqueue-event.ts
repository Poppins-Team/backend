import type { Outbox } from '../../domain/audit/repositories/outbox.js';
import type { EnqueueEvent } from './contract.js';

export function createEnqueueEvent(deps: { outbox: Outbox }): EnqueueEvent {
  return (event, tx) => deps.outbox.enqueue(event, tx);
}
