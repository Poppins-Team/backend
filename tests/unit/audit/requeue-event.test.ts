import { beforeEach, describe, expect, it } from 'vitest';
import type { OutboxRequeue } from '../../../src/domain/audit/repositories/outbox.js';
import { createRequeueEvent } from '../../../src/application/audit/requeue-event.js';

interface MemEvent {
  id: string;
  eventType: string;
  aggregateId: string;
  state: 'pendiente' | 'publicado' | 'error';
  tries: number;
  error: string | null;
}

const tx = { type: 'transaction' as const };

let events: MemEvent[];

class MemQueue implements OutboxRequeue {
  async requeueExhausted(eventId: string, eventType: string) {
    const e = events.find((x) => x.id === eventId && x.eventType === eventType);
    if (!e) return { result: 'not_found' as const };
    if (e.state !== 'error') return { result: 'not_exhausted' as const };
    Object.assign(e, { state: 'pendiente', tries: 0, error: null });
    return { result: 'requeued' as const, aggregateId: e.aggregateId };
  }
}

beforeEach(() => {
  events = [];
});

describe('requeue-event', () => {
  it('PR-125-001 · requeueEvent reencola un evento agotado (estado error) y devuelve el aggregateId [BE-017]', async () => {
    events.push({ id: 'e-1', eventType: 'reembolso_requerido', aggregateId: 'r-100', state: 'error', tries: 3, error: 'Timeout' });
    const requeue = createRequeueEvent({ outbox: new MemQueue() });
    const result = await requeue('e-1', 'reembolso_requerido', tx);
    expect(result).toEqual({ result: 'requeued', aggregateId: 'r-100' });
    expect(events.find((e: MemEvent) => e.id === 'e-1')!.state).toBe('pendiente');
    expect(events.find((e: MemEvent) => e.id === 'e-1')!.tries).toBe(0);
    expect(events.find((e: MemEvent) => e.id === 'e-1')!.error).toBeNull();
  });

  it('PR-125-002 · requeueEvent devuelve not_found para un id inexistente [BE-017]', async () => {
    const requeue = createRequeueEvent({ outbox: new MemQueue() });
    const result = await requeue('e-999', 'reembolso_requerido', tx);
    expect(result).toEqual({ result: 'not_found' });
  });

  it('PR-125-003 · requeueEvent devuelve not_exhausted para un evento que no está agotado (pendiente o publicado) [BE-017]', async () => {
    events.push({ id: 'e-1', eventType: 'reembolso_requerido', aggregateId: 'r-100', state: 'pendiente', tries: 1, error: null });
    const requeue = createRequeueEvent({ outbox: new MemQueue() });
    const result = await requeue('e-1', 'reembolso_requerido', tx);
    expect(result).toEqual({ result: 'not_exhausted' });
    expect(events.find((e: MemEvent) => e.id === 'e-1')!.state).toBe('pendiente');
  });

  it('PR-125-004 · requeueEvent ignora eventos de otro tipo [BE-017]', async () => {
    events.push({ id: 'e-1', eventType: 'pago_procesado', aggregateId: 'r-100', state: 'error', tries: 3, error: 'Timeout' });
    const requeue = createRequeueEvent({ outbox: new MemQueue() });
    const result = await requeue('e-1', 'reembolso_requerido', tx);
    expect(result).toEqual({ result: 'not_found' });
  });
});