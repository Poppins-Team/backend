import type { OutboxQueue } from '../../domain/audit/repositories/outbox.js';
import type { Reloj } from '../../shared/clock.js';
import type { Logger } from '../../shared/log.js';
import type { EventHandler, OutboxProcessor } from './contract.js';

export interface OutboxProcessorDeps {
  queue: OutboxQueue;
  /** En orden: los idempotentes primero (tiempo real, reembolsos) y `notificar` al final (CP7.2). */
  handlers: readonly EventHandler[];
  clock: Reloj;
  logger: Logger;
  batchSize?: number;
  /** Cuánto tiempo queda reservado un evento tomado antes de volver a la cola si el worker muere. */
  leaseSeconds?: number;
  maxTries?: number;
  /** Espera del primer reintento; se duplica en cada intento (espera progresiva). */
  baseDelaySeconds?: number;
}

const MAX_TRIES = 5;

/** Mensaje seguro para `ultimo_error`: solo el tipo y el código, nunca datos del evento (RS-22). */
function describe(e: unknown): string {
  if (e && typeof e === 'object') {
    const { name, codigo } = e as { name?: string; codigo?: string };
    return [name ?? 'Error', codigo].filter(Boolean).join(': ');
  }
  return 'Error';
}

/**
 * Procesador de la outbox (CP7.2). Toma un lote (dos workers nunca toman el mismo evento), corre los manejadores en
 * orden y marca `publicado`; si uno falla, el evento vuelve a la cola con espera progresiva y, al quinto intento,
 * queda en `error` con un log de alerta. Un fallo externo nunca revierte la operación de negocio: ya está confirmada.
 */
export function createOutboxProcessor(deps: OutboxProcessorDeps): OutboxProcessor {
  const batchSize = deps.batchSize ?? 20;
  const leaseSeconds = deps.leaseSeconds ?? 60;
  const maxTries = deps.maxTries ?? MAX_TRIES;
  const baseDelay = deps.baseDelaySeconds ?? 5;

  return {
    async processBatch(onlyIds) {
      const events = await deps.queue.claim(batchSize, leaseSeconds, onlyIds);
      let published = 0;
      let retried = 0;
      let failed = 0;
      for (const e of events) {
        try {
          for (const handle of deps.handlers) {
            await handle({ eventId: e.id, eventType: e.eventType, aggregate: e.aggregate, aggregateId: e.aggregateId, payload: e.payload });
          }
          await deps.queue.markPublished(e.id);
          published++;
        } catch (err) {
          const tries = e.tries + 1;
          if (tries >= maxTries) {
            await deps.queue.markFailed(e.id, describe(err), null);
            deps.logger.error({ alerta: 'outbox', idEvento: e.id, tipo: e.eventType, intentos: tries, error: describe(err) }, 'evento de la outbox agotó sus reintentos');
            failed++;
          } else {
            const retryAt = new Date(deps.clock.ahora().getTime() + baseDelay * 2 ** (tries - 1) * 1000);
            await deps.queue.markFailed(e.id, describe(err), retryAt);
            deps.logger.warn({ idEvento: e.id, tipo: e.eventType, intentos: tries, error: describe(err) }, 'evento de la outbox con fallo: se reintentará');
            retried++;
          }
        }
      }
      return { published, retried, failed };
    },
  };
}
