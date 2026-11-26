import { beforeEach, describe, expect, it } from 'vitest';
import type { WorkerEvent } from '../../../src/application/audit/contract.js';
import { createOutboxProcessor } from '../../../src/application/audit/outbox-processor.js';
import { createRefundProcessor } from '../../../src/application/payments/refund-processor.js';
import { createRealtimeRelay } from '../../../src/application/tracking/realtime-relay.js';
import type { ClaimedEvent, OutboxQueue } from '../../../src/domain/audit/repositories/outbox.js';
import { loggerNulo, type Logger } from '../../../src/shared/log.js';
import { startWorker } from '../../../src/worker-runner.js';
import { RelojFalso } from '../../support/doubles/fake-clock.js';
import { PublicadorMemoria } from '../../support/doubles/other-doubles.js';

/** Outbox, relevo a tiempo real, reembolsos y ejecutor del worker (CP7.2) con dobles en memoria. */
interface MemEvent extends ClaimedEvent { state: 'pendiente' | 'publicado' | 'error'; retryAt: Date | null; leased: boolean; error: string | null }

/** Cola en memoria con la semántica de `claim`: un evento tomado no lo toma otro hasta que se marque. */
class MemQueue implements OutboxQueue {
  events: MemEvent[] = [];
  add(eventType: string, aggregateId = 'r-1', payload: Record<string, unknown> = {}): MemEvent {
    const e: MemEvent = { id: `e-${this.events.length + 1}`, eventType, aggregate: 'reserva', aggregateId, payload, tries: 0, state: 'pendiente', retryAt: null, leased: false, error: null };
    this.events.push(e);
    return e;
  }
  async claim(limit: number): Promise<ClaimedEvent[]> {
    const free = this.events.filter((e) => e.state === 'pendiente' && !e.leased).slice(0, limit);
    for (const e of free) e.leased = true;
    return free.map((e) => ({ ...e }));
  }
  async markPublished(id: string): Promise<void> {
    Object.assign(this.events.find((e) => e.id === id)!, { state: 'publicado', leased: false });
  }
  async markFailed(id: string, error: string, retryAt: Date | null): Promise<void> {
    const e = this.events.find((x) => x.id === id)!;
    Object.assign(e, { tries: e.tries + 1, error, retryAt, leased: false, state: retryAt ? 'pendiente' : 'error' });
  }
}

let queue: MemQueue;
let calls: string[];
const clock = new RelojFalso(new Date('2026-11-24T12:00:00Z'));
const logs: { level: string; data: Record<string, unknown> }[] = [];
const logger = {
  debug: () => undefined, info: () => undefined,
  warn: (data: Record<string, unknown>) => { logs.push({ level: 'warn', data }); },
  error: (data: Record<string, unknown>) => { logs.push({ level: 'error', data }); },
} as unknown as Logger;

beforeEach(() => {
  queue = new MemQueue();
  calls = [];
  logs.length = 0;
});

describe('procesador de la outbox', () => {
  it('PR-72-001 · corre los manejadores en orden y marca publicado; dos workers a la vez procesan cada evento una sola vez [CP7.2, D-16]', async () => {
    for (let i = 0; i < 6; i++) queue.add('prueba');
    const handler = async (e: WorkerEvent) => { calls.push(e.eventId); await new Promise((r) => setTimeout(r, 1)); };
    const a = createOutboxProcessor({ queue, handlers: [handler], clock, logger: loggerNulo, batchSize: 4 });
    const b = createOutboxProcessor({ queue, handlers: [handler], clock, logger: loggerNulo, batchSize: 4 });
    const [ra, rb] = await Promise.all([a.processBatch(), b.processBatch()]);
    expect(ra.published + rb.published).toBe(6);
    expect([...calls].sort()).toEqual(['e-1', 'e-2', 'e-3', 'e-4', 'e-5', 'e-6']);
    expect(queue.events.every((e) => e.state === 'publicado')).toBe(true);
  });

  it('PR-72-002 · si el publicador falla, el evento vuelve a la cola con espera progresiva y notificar (al final) no corre; al reintentar se notifica una sola vez [CP7.2]', async () => {
    const e = queue.add('servicio_iniciado');
    let fail = true;
    const publisher = async () => { calls.push('publicar'); if (fail) throw Object.assign(new Error('caído'), { codigo: 'realtime_no_disponible' }); };
    const notify = async () => { calls.push('notificar'); };
    const p = createOutboxProcessor({ queue, handlers: [publisher, notify], clock, logger, baseDelaySeconds: 5 });

    expect(await p.processBatch()).toEqual({ published: 0, retried: 1, failed: 0 });
    expect(e).toMatchObject({ state: 'pendiente', tries: 1, error: 'Error: realtime_no_disponible', retryAt: new Date('2026-11-24T12:00:05Z') });
    expect(calls).toEqual(['publicar']);
    fail = false;
    expect(await p.processBatch()).toEqual({ published: 1, retried: 0, failed: 0 });
    expect(calls).toEqual(['publicar', 'publicar', 'notificar']);
  });

  it('PR-72-003 · la espera se duplica en cada intento y al quinto fallo queda en error con un log de alerta [CP7.2]', async () => {
    const e = queue.add('prueba');
    const p = createOutboxProcessor({ queue, handlers: [async () => { throw new Error('siempre'); }], clock, logger, baseDelaySeconds: 5 });
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      await p.processBatch();
      if (e.retryAt) waits.push((e.retryAt.getTime() - clock.ahora().getTime()) / 1000);
    }
    expect(waits).toEqual([5, 10, 20, 40]);
    expect(e).toMatchObject({ state: 'error', tries: 5 });
    expect(logs.filter((l) => l.level === 'error')).toEqual([{ level: 'error', data: expect.objectContaining({ alerta: 'outbox', idEvento: e.id, intentos: 5 }) }]);
  });
});

describe('relevo a tiempo real y reembolsos', () => {
  it('PR-72-004 · el relevo publica estado (sin montos, documentos ni dirección) y cierre al completar o cancelar; ignora eventos que no son de la reserva [CP7.3, D-16, RS-17]', async () => {
    const publisher = new PublicadorMemoria();
    let state = 'en_camino';
    const relay = createRealtimeRelay({
      snapshots: { snapshot: async () => ({ state, lastEvent: 'en_camino', etaMinutes: 15, at: new Date('2026-11-24T12:00:00Z') }) },
      publisher,
    });
    const ev = (eventType: string, aggregate = 'reserva'): WorkerEvent => ({ eventId: 'e-1', eventType, aggregate, aggregateId: 'r-1', payload: { montoCentavos: 9 } });
    await relay(ev('personal_en_camino'));
    expect(publisher.publicados).toEqual([{ idReserva: 'r-1', evento: {
      evento: 'estado', carga: { estado_reserva: 'en_camino', evento_seguimiento: 'en_camino', eta_minutos: 15, fecha: '2026-11-24T12:00:00.000Z' },
    } }]);
    state = 'completada';
    await relay(ev('servicio_completado'));
    expect(publisher.publicados.slice(1).map((p) => p.evento.evento)).toEqual(['estado', 'cierre']);
    await relay(ev('ticket_abierto', 'ticket'));
    await relay(ev('pago_procesado'));
    expect(publisher.publicados).toHaveLength(3);
  });

  it('PR-72-005 · el reembolso usa el id del evento como referencia (un reintento no devuelve dos veces), el monto del evento o el cobro completo; si la pasarela lo rechaza, lanza para reintentar [D-28, CP7.2]', async () => {
    const asked: { referencia: string; referenciaReembolso: string; monto: number }[] = [];
    let answer: 'aprobado' | 'rechazado' = 'aprobado';
    const refund = createRefundProcessor({
      payments: { chargeOf: async (id) => (id === 'r-1' ? { reference: 'REF-1', chargedCents: 100_000 } : null) },
      gateway: { reembolsar: async (d) => { asked.push(d); return { resultado: answer, referenciaReembolso: d.referenciaReembolso }; } },
    });
    await refund({ eventId: 'ev-9', eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: 'r-1', payload: { montoCentavos: 70_000 } });
    await refund({ eventId: 'ev-10', eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: 'r-1', payload: {} });
    await refund({ eventId: 'ev-11', eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: 'r-sin-pago', payload: {} });
    await refund({ eventId: 'ev-12', eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: 'r-1', payload: {} });
    expect(asked).toEqual([
      { referencia: 'REF-1', referenciaReembolso: 'RQ-ev-9', monto: 70_000 },
      { referencia: 'REF-1', referenciaReembolso: 'RQ-ev-10', monto: 100_000 },
    ]);
    answer = 'rechazado';
    await expect(refund({ eventId: 'ev-13', eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: 'r-1', payload: {} }))
      .rejects.toMatchObject({ codigo: 'reembolso_rechazado' });
  });
});

describe('ejecutor del worker', () => {
  it('PR-72-006 · las vueltas no se solapan, un error no detiene el bucle y el apagado espera la vuelta en curso [CP7.2]', async () => {
    let active = 0;
    let maxActive = 0;
    let outboxRuns = 0;
    let finishedAfterStop = false;
    const worker = startWorker({
      processOutbox: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        outboxRuns++;
        await new Promise((r) => setTimeout(r, 15));
        active--;
        if (outboxRuns === 2) throw new Error('falla una vez');
        return { published: 0, retried: 0, failed: 0 };
      },
      expireHolds: async () => ({ confirmed: 0, cancelled: 0 }),
      purgeIdempotency: async () => { await new Promise((r) => setTimeout(r, 30)); finishedAfterStop = true; return 0; },
    }, { logger, outboxEveryMs: 1, holdsEveryMs: 1_000, purgeEveryMs: 1_000 });
    await new Promise((r) => setTimeout(r, 120));
    await worker.stop();
    expect(finishedAfterStop).toBe(true);
    expect(maxActive).toBe(1);
    expect(outboxRuns).toBeGreaterThan(2);
    const after = outboxRuns;
    await new Promise((r) => setTimeout(r, 40));
    expect(outboxRuns).toBe(after);
    expect(logs.some((l) => l.level === 'error' && l.data.tarea === 'outbox')).toBe(true);
  });
});
