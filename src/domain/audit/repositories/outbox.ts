import type { Transaction } from '../../common/unit-of-work.js';

/** Evento para el worker (CP7.2). El payload es mínimo y sin datos sensibles (RS-22). */
export interface OutboxEvent {
  eventType: string;
  aggregate: string;
  aggregateId: string;
  payload?: Record<string, string | number | boolean | null>;
}

/** `interno.outbox` (módulo audit): se inserta dentro de la transacción del negocio; solo el worker lo marca. */
export interface Outbox {
  enqueue(event: OutboxEvent, tx: Transaction): Promise<void>;
}

/** Un evento que el worker tomó para procesar. */
export interface ClaimedEvent {
  id: string;
  eventType: string;
  aggregate: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  /** Intentos fallidos anteriores. */
  tries: number;
}

/**
 * La cola de la outbox para el worker (CP7.2). `claim` toma eventos `pendiente` vencidos con `FOR UPDATE SKIP LOCKED`
 * y los reserva por `leaseSeconds` (corre `proximo_intento`): dos workers nunca toman el mismo, y si un worker muere
 * con eventos tomados, vuelven a la cola al vencer la reserva.
 */
export interface OutboxQueue {
  /** `onlyIds`: solo esos eventos (las pruebas lo usan para no tocar eventos ajenos de la base compartida). */
  claim(limit: number, leaseSeconds: number, onlyIds?: readonly string[]): Promise<ClaimedEvent[]>;
  markPublished(id: string): Promise<void>;
  /** Suma un intento y guarda el error; con `retryAt` vuelve a la cola, sin él queda en `error` (agotado). */
  markFailed(id: string, error: string, retryAt: Date | null): Promise<void>;
}

export type RequeueOutcome = { result: 'requeued'; aggregateId: string } | { result: 'not_found' } | { result: 'not_exhausted' };

/**
 * BE-017: volver a encolar un evento agotado (`estado = 'error'`) de un tipo dado, a pedido de un administrador. Es del módulo
 * `audit` (dueño de la tabla); el worker sigue siendo quien procesa y marca el evento.
 */
export interface OutboxRequeue {
  requeueExhausted(eventId: string, eventType: string, tx: Transaction): Promise<RequeueOutcome>;
}
