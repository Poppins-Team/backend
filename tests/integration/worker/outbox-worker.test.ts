import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WorkerEvent } from '../../../src/application/audit/contract.js';
import { createOutboxProcessor } from '../../../src/application/audit/outbox-processor.js';
import { crearContenedor, type Contenedor } from '../../../src/composition/container.js';
import { OutboxPg } from '../../../src/infrastructure/repositories/audit/outbox.pg.js';
import { RelojSistema } from '../../../src/infrastructure/adapters/system-clock.js';
import { loggerNulo } from '../../../src/shared/log.js';
import { startWorker } from '../../../src/worker-runner.js';
import type { TestBooking } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * Outbox y worker contra Supabase real (CP7.2, "Completo cuando"). La base es compartida: el worker de las pruebas
 * solo toma los eventos y las reservas de la corrida (filtro por id), nunca los de otros.
 */
let run: TestRunContext;
let container: Contenedor;

beforeAll(async () => {
  run = await startTestRun();
  container = crearContenedor(run.config);
}, 60_000);

afterAll(async () => {
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.cerrar();
  await run.finish();
}, 180_000);

/** Inserta eventos de prueba sobre una reserva de la corrida y los registra para la limpieza. */
async function events(booking: TestBooking, type: string, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = (await run.pool.query<{ id: string }>(
      "insert into interno.outbox (tipo_evento, agregado, id_agregado, payload) values ($1, 'reserva', $2, '{}'::jsonb) returning id",
      [type, booking.bookingId])).rows[0]!.id;
    run.registry.addRow('interno.outbox', id);
    ids.push(id);
  }
  return ids;
}

const rows = async (ids: readonly string[]) => (await run.pool.query<{ id: string; estado: string; intentos: number; ultimo_error: string | null }>(
  'select id, estado, intentos, ultimo_error from interno.outbox where id = any($1::uuid[]) order by id', [[...ids]])).rows;

describe('outbox y worker contra Supabase real', () => {
  it('PR-72-007 · dos workers a la vez sobre la outbox real: cada evento se procesa una sola vez y queda publicado [CP7.2, D-16]', async () => {
    const booking = await run.factory.booking('confirmada');
    const ids = await events(booking, 'prueba_worker', 8);
    const seen: string[] = [];
    const handler = async (e: WorkerEvent) => { seen.push(e.eventId); await new Promise((r) => setTimeout(r, 20)); };
    const make = () => createOutboxProcessor({ queue: new OutboxPg(run.pool), handlers: [handler], clock: new RelojSistema(), logger: loggerNulo, batchSize: 3 });
    const a = make();
    const b = make();
    let total = 0;
    for (let round = 0; round < 4 && total < 8; round++) {
      const [ra, rb] = await Promise.all([a.processBatch(ids), b.processBatch(ids)]);
      total += ra.published + rb.published;
    }
    expect(total).toBe(8);
    expect([...seen].sort()).toEqual([...ids].sort());
    expect((await rows(ids)).every((r) => r.estado === 'publicado')).toBe(true);
  }, 120_000);

  it('PR-72-008 · un fallo simulado del publicador deja el evento pendiente con su intento y error, sin notificar; al reintentar se publica y notifica una sola vez; agotado queda en error [CP7.2]', async () => {
    const booking = await run.factory.booking('confirmada');
    const [id] = await events(booking, 'prueba_worker', 1);
    let fail = true;
    let notified = 0;
    const processor = createOutboxProcessor({
      queue: new OutboxPg(run.pool),
      handlers: [async () => { if (fail) throw Object.assign(new Error('caído'), { codigo: 'realtime_no_disponible' }); }, async () => { notified++; }],
      clock: new RelojSistema(), logger: loggerNulo, baseDelaySeconds: 1,
    });
    expect(await processor.processBatch([id!])).toEqual({ published: 0, retried: 1, failed: 0 });
    expect(await rows([id!])).toEqual([expect.objectContaining({ estado: 'pendiente', intentos: 1, ultimo_error: 'Error: realtime_no_disponible' })]);
    expect(notified).toBe(0);
    // Antes de que venza la espera, el evento no se vuelve a tomar.
    expect(await processor.processBatch([id!])).toEqual({ published: 0, retried: 0, failed: 0 });
    await run.pool.query('update interno.outbox set proximo_intento = now() where id = $1', [id]);
    fail = false;
    expect(await processor.processBatch([id!])).toEqual({ published: 1, retried: 0, failed: 0 });
    expect(notified).toBe(1);

    const [other] = await events(booking, 'prueba_worker', 1);
    const doomed = createOutboxProcessor({
      queue: new OutboxPg(run.pool), handlers: [async () => { throw new Error('siempre'); }], clock: new RelojSistema(), logger: loggerNulo, maxTries: 2,
    });
    await doomed.processBatch([other!]);
    await run.pool.query('update interno.outbox set proximo_intento = now() where id = $1', [other]);
    expect(await doomed.processBatch([other!])).toEqual({ published: 0, retried: 0, failed: 1 });
    expect(await rows([other!])).toEqual([expect.objectContaining({ estado: 'error', intentos: 2 })]);
  }, 120_000);

  it('PR-72-009 · con el worker en marcha, un evento encolado sale publicado en menos de 5 s [P4, CP7.2]', async () => {
    const booking = await run.factory.booking('confirmada');
    const [id] = await events(booking, 'prueba_worker', 1);
    const start = Date.now();
    const worker = startWorker({
      processOutbox: () => container.interno.worker.processOutbox([id!]),
      expireHolds: async () => ({ confirmed: 0, cancelled: 0 }),
      purgeIdempotency: async () => 0,
    }, { logger: loggerNulo, outboxEveryMs: 500 });
    try {
      let state = 'pendiente';
      while (state !== 'publicado' && Date.now() - start < 10_000) {
        await new Promise((r) => setTimeout(r, 100));
        state = (await rows([id!]))[0]!.estado;
      }
      expect(state).toBe('publicado');
      expect(Date.now() - start).toBeLessThan(5_000);
    } finally {
      await worker.stop();
    }
  }, 60_000);

  it('PR-72-010 · una reserva agendada con la retención vencida se cancela en la primera vuelta del programador (≤ 2 min): libera el cupo y encola reserva_cancelada [P5, D-35, CP7.2]', async () => {
    const expired = await run.factory.booking('agendada');
    const fresh = await run.factory.booking('agendada');
    await run.pool.query("update public.reserva set fecha_creacion = now() - interval '26 minutes' where id_reserva = $1", [expired.bookingId]);
    const start = Date.now();
    const worker = startWorker({
      processOutbox: async () => ({ published: 0, retried: 0, failed: 0 }),
      expireHolds: () => container.interno.worker.expireHolds({ onlyBookingIds: [expired.bookingId, fresh.bookingId] }),
      purgeIdempotency: async () => 0,
    }, { logger: loggerNulo, holdsEveryMs: 60_000 });
    try {
      const state = async (b: TestBooking) => (await run.pool.query<{ estado_reserva: string; motivo_cancelacion: string | null }>(
        'select estado_reserva, motivo_cancelacion from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!;
      let current = await state(expired);
      while (current.estado_reserva !== 'cancelada' && Date.now() - start < 120_000) {
        await new Promise((r) => setTimeout(r, 200));
        current = await state(expired);
      }
      expect(current).toEqual({ estado_reserva: 'cancelada', motivo_cancelacion: 'retencion_vencida' });
      expect(Date.now() - start).toBeLessThan(120_000);
      expect((await state(fresh)).estado_reserva).toBe('agendada');
      const occupied = (await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [expired.slotId])).rows[0]!.cupos_ocupados;
      expect(occupied).toBe(0);
      const queued = (await run.pool.query<{ n: number }>(
        "select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'reserva_cancelada'", [expired.bookingId])).rows[0]!.n;
      expect(queued).toBe(1);
    } finally {
      await worker.stop();
    }
  }, 180_000);
});
