import type { Transaccion } from '../../common/unit-of-work.js';

/** Evento para el worker (CP7.2). El payload es mínimo y sin datos sensibles (RS-22). */
export interface OutboxEvent {
  eventType: string;
  aggregate: string;
  aggregateId: string;
  payload?: Record<string, string | number | boolean | null>;
}

/** `interno.outbox` (módulo audit): se inserta dentro de la transacción del negocio; solo el worker lo marca. */
export interface Outbox {
  enqueue(event: OutboxEvent, tx: Transaccion): Promise<void>;
}
