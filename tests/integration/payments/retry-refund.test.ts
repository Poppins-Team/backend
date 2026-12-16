import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createOutboxProcessor } from '../../../src/application/audit/outbox-processor.js';
import { createRefundProcessor } from '../../../src/application/payments/refund-processor.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { SystemClock } from '../../../src/infrastructure/adapters/system-clock.js';
import { OutboxPg } from '../../../src/infrastructure/repositories/audit/outbox.pg.js';
import { PaymentsPg } from '../../../src/infrastructure/repositories/payments/payments.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BE-017 contra la base local: reintento de un reembolso agotado con la outbox y el worker reales. */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  const bookings = run.registry.rows('public.reserva');
  const ids = (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows;
  for (const r of ids) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const outbox = () => new OutboxPg(run.pool);

/** Un reembolso exhausto: evento `reembolso_requerido` sobre una reserva pagada, marcado como agotado (`error`). */
async function exhaustedRefund(): Promise<{ eventId: string; bookingId: string }> {
  const booking = await run.factory.booking('confirmada');
  const eventId = (await run.pool.query<{ id: string }>(
    "insert into interno.outbox (tipo_evento, agregado, id_agregado, payload) values ('reembolso_requerido', 'reserva', $1, $2::jsonb) returning id",
    [booking.bookingId, JSON.stringify({ montoCentavos: 50_000 })])).rows[0]!.id;
  run.registry.addRow('interno.outbox', eventId);
  await outbox().markFailed(eventId, 'pasarela caída', null);
  return { eventId, bookingId: booking.bookingId };
}

const row = async (id: string) => (await run.pool.query<{ estado: string; intentos: number; ultimo_error: string | null }>(
  'select estado, intentos, ultimo_error from interno.outbox where id = $1', [id])).rows[0]!;

async function listedAsPending(headers: Record<string, string>, eventId: string): Promise<boolean> {
  for (let page = 1; page <= 60; page++) {
    const res = await request(app).get(api('/admin/reembolsos/pendientes')).query({ pagina: page, limite: 50 }).set(headers);
    expect(res.status).toBe(200);
    if ((res.body.elementos as Array<{ idEvento: string }>).some((i) => i.idEvento === eventId)) return true;
    if (page * 50 >= res.body.total) return false;
  }
  return false;
}

describe('BE-017 · reintentar un reembolso agotado, con la base real', () => {
  it('PR-125-009 · el reembolso agotado figura en pendientes; reintentar lo deja pendiente con 0 intentos y el worker lo publica pidiendo el reembolso siempre con la referencia RQ-<id>; repetir → 409; la bitácora guarda el motivo [BE-017]', async () => {
    const { eventId, bookingId } = await exhaustedRefund();
    const finance = await bearer(await run.factory.admin('finanzas'));
    expect((await row(eventId)).estado).toBe('error');
    expect(await listedAsPending(finance, eventId)).toBe(true);

    const reason = 'La pasarela estuvo caída, se reintenta';
    const res = await request(app).post(api(`/admin/reembolsos/${eventId}/reintentar`)).set(finance).send({ motivo: reason });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ estado: 'en_cola' });
    expect(await row(eventId)).toEqual({ estado: 'pendiente', intentos: 0, ultimo_error: null });

    // Ya en cola: un segundo reintento no hace nada.
    const again = await request(app).post(api(`/admin/reembolsos/${eventId}/reintentar`)).set(finance).send({ motivo: reason });
    expect(again.status).toBe(409);
    expect(again.body.error.codigo).toBe('refund_not_exhausted');

    // El worker real: la pasarela falla una vez y luego responde; el evento acaba publicado.
    const calls: Array<{ refundReference: string; amount: number }> = [];
    let down = true;
    const gateway = {
      refund: async (d: { refundReference: string; amount: number }) => {
        calls.push({ refundReference: d.refundReference, amount: d.amount });
        if (down) throw new Error('caída');
        return { result: 'aprobado' as const, refundReference: d.refundReference };
      },
    };
    const processor = createOutboxProcessor({
      queue: outbox(), handlers: [createRefundProcessor({ payments: new PaymentsPg(run.pool), gateway })],
      clock: new SystemClock(), logger: nullLogger, baseDelaySeconds: 1,
    });
    expect(await processor.processBatch([eventId])).toEqual({ published: 0, retried: 1, failed: 0 });
    expect(await row(eventId)).toMatchObject({ estado: 'pendiente', intentos: 1 });
    down = false;
    await run.pool.query("update interno.outbox set proximo_intento = now() where id = $1", [eventId]);
    expect(await processor.processBatch([eventId])).toEqual({ published: 1, retried: 0, failed: 0 });
    expect((await row(eventId)).estado).toBe('publicado');
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.refundReference === `RQ-${eventId}` && c.amount === 50_000)).toBe(true);
    expect(await listedAsPending(finance, eventId)).toBe(false);

    // Ya publicado: tampoco se reintenta.
    const done = await request(app).post(api(`/admin/reembolsos/${eventId}/reintentar`)).set(finance).send({ motivo: reason });
    expect(done.status).toBe(409);

    const audit = (await run.pool.query<{ accion: string; motivo: string; valor_nuevo: Record<string, unknown> | null }>(
      "select accion, motivo, valor_nuevo from public.bitacora_auditoria where entidad_afectada = 'reserva' and id_entidad_afectada = $1 order by fecha_creacion", [bookingId])).rows;
    expect(audit.map((a) => [a.accion, a.motivo])).toEqual([['reintentar_reembolso', reason]]);
  }, 240_000);

  it('PR-125-010 · un id inexistente y un evento de otro tipo → 404 refund_not_found; sin reencolar nada [BE-017]', async () => {
    const finance = await bearer(await run.factory.admin('finanzas'));
    const missing = await request(app).post(api('/admin/reembolsos/00000000-0000-4000-8000-000000000000/reintentar')).set(finance).send({ motivo: 'Motivo válido' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.codigo).toBe('refund_not_found');

    const booking = await run.factory.booking('confirmada');
    const otherId = (await run.pool.query<{ id: string }>(
      "insert into interno.outbox (tipo_evento, agregado, id_agregado, payload) values ('prueba_worker', 'reserva', $1, '{}'::jsonb) returning id", [booking.bookingId])).rows[0]!.id;
    run.registry.addRow('interno.outbox', otherId);
    await outbox().markFailed(otherId, 'x', null);
    const other = await request(app).post(api(`/admin/reembolsos/${otherId}/reintentar`)).set(finance).send({ motivo: 'Motivo válido' });
    expect(other.status).toBe(404);
    expect(other.body.error.codigo).toBe('refund_not_found');
    expect((await row(otherId)).estado).toBe('error');
  }, 120_000);
});
