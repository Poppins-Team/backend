import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import type { SimulatedGateway } from '../../../src/infrastructure/adapters/simulated-gateway.js';
import type { Logger } from '../../../src/shared/log.js';
import type { TestCompany, TestHousehold, TestSlot } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Pagar de punta a punta con la app real y la pasarela simulada (CP3.4, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let gateway: SimulatedGateway;
let app: Express;

// Logger que guarda cada línea, para comprobar que no se registran datos de tarjeta (PR-34-017).
const lines: string[] = [];
const capturingLogger: Logger = {
  debug: (data, message) => { lines.push(JSON.stringify({ datos: data, mensaje: message })); },
  info: (data, message) => { lines.push(JSON.stringify({ datos: data, mensaje: message })); },
  warn: (data, message) => { lines.push(JSON.stringify({ datos: data, mensaje: message })); },
  error: (data, message) => { lines.push(JSON.stringify({ datos: data, mensaje: message })); },
  child: () => capturingLogger,
};

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  gateway = container.adapters.gateway;
  app = createApp({ cases: container.cases, http: container.http, logger: capturingLogger });
}, 60_000);

afterAll(async () => {
  // El pago crea filas que el registro no conoce: se registran antes de limpiar (orden de CLEANUP_ORDER).
  const bookingIds = run.registry.rows('public.reserva');
  const ids = async (sql: string) => (await run.pool.query<{ id: string }>(sql, [bookingIds])).rows.map((r) => r.id);
  for (const id of await ids('select id from interno.intento_pago where id_reserva = any($1::uuid[])')) run.registry.addRow('interno.intento_pago', id);
  for (const id of await ids('select id_pago as id from public.pago where id_reserva = any($1::uuid[])')) run.registry.addRow('public.pago', id);
  for (const id of await ids('select id from interno.outbox where id_agregado = any($1::uuid[])')) run.registry.addRow('interno.outbox', id);
  await container?.close();
  await run.finish();
}, 180_000);

interface Offer { company: TestCompany; category: string; slot: TestSlot }

async function offer(capacity = 3): Promise<Offer> {
  const company = await run.factory.certifiedCompany();
  const category = await run.factory.category();
  await run.factory.offerService(company, category, 200_000);
  const slot = await run.factory.slot(company, { capacity });
  return { company, category, slot };
}

const tokenOf = async (household: TestHousehold) => (await run.factory.session(household)).accessToken;

async function book(household: TestHousehold, o: Offer) {
  const res = await request(app).post('/api/v1/hogar/reservas').set('Authorization', `Bearer ${await tokenOf(household)}`).set('Idempotency-Key', randomUUID())
    .send({ idEmpresa: o.company.companyId, idCategoria: o.category, idCupo: o.slot.slotId, idDireccion: household.addressId });
  expect(res.status).toBe(201);
  run.registry.addRow('public.reserva', res.body.idReserva);
  return res.body as { idReserva: string; desglose: { totalCentavos: number } };
}

/** Un hogar con una reserva agendada lista para pagar. */
async function bookedHousehold() {
  const o = await offer();
  const household = await run.factory.household();
  const booking = await book(household, o);
  return { o, household, booking, bookingId: booking.idReserva };
}

async function pay(household: TestHousehold, bookingId: string, key: string | null = randomUUID(), body: object = { metodoPagoTipo: 'tarjeta_credito' }) {
  const req = request(app).post(`/api/v1/hogar/reservas/${bookingId}/pago`).set('Authorization', `Bearer ${await tokenOf(household)}`);
  if (key) req.set('Idempotency-Key', key);
  return req.send(body);
}

const paymentStatus = async (household: TestHousehold, bookingId: string) =>
  request(app).get(`/api/v1/hogar/reservas/${bookingId}/pago`).set('Authorization', `Bearer ${await tokenOf(household)}`);

const simulate = (ref: string, result: 'aprobado' | 'rechazado') =>
  request(app).get(`/api/v1/pasarela-simulada/pagar/${ref}`).query({ resultado: result });

/** Notificación con el cuerpo crudo exacto (la firma se calcula sobre esos bytes). */
const notify = (body: string, signature: string) =>
  request(app).post('/api/v1/pagos/notificacion').set('Content-Type', 'application/json').set('x-pasarela-firma', signature).send(body);

const state = async (bookingId: string) =>
  (await run.pool.query<{ estado_reserva: string }>('select estado_reserva from public.reserva where id_reserva = $1', [bookingId])).rows[0]!.estado_reserva;

const count = async (sql: string, params: unknown[]) => (await run.pool.query<{ n: number }>(sql, params)).rows[0]!.n;

describe('pagar contra Supabase real', () => {
  it('PR-34-022 · aprobado de punta a punta: sesión con referencia y URL de la página alojada; el reenvío con la misma clave da la misma referencia y un solo intento; la página aprueba → reserva confirmada y pago aprobado por el total [RF-05, RN-09]', async () => {
    const { household, booking, bookingId } = await bookedHousehold();
    const key = randomUUID();
    const first = await pay(household, bookingId, key);
    expect(first.status).toBe(201);
    const ref: string = first.body.referencia;
    expect(first.body.urlPago).toMatch(new RegExp(`/pasarela-simulada/pagar/${ref}$`));
    expect(Number.isNaN(Date.parse(first.body.expira))).toBe(false);

    const again = await pay(household, bookingId, key);
    expect(again.status).toBe(201);
    expect(again.body.referencia).toBe(ref);
    expect(await count('select count(*)::int as n from interno.intento_pago where id_reserva = $1', [bookingId])).toBe(1);

    const sim = await simulate(ref, 'aprobado');
    expect(sim.status).toBe(200);
    expect(sim.body).toEqual({ recibido: true, referencia: ref, resultado: 'confirmada' });
    expect(await state(bookingId)).toBe('confirmada');

    const status = await paymentStatus(household, bookingId);
    expect(status.body.pago).toMatchObject({ estado: 'aprobado', montoCobradoCentavos: booking.desglose.totalCentavos, metodoPago: 'tarjeta_credito' });
    expect(status.body.intentos).toEqual([expect.objectContaining({ referencia: ref, resultado: 'aprobado' })]);
  }, 120_000);

  it('PR-34-023 · rechazos: el 1.º y el 2.º dejan la reserva agendada y se puede reintentar; el 3.º la cancela y libera el cupo [D-25]', async () => {
    const { o, household, bookingId } = await bookedHousehold();
    const occupied = async () => (await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [o.slot.slotId])).rows[0]!.cupos_ocupados;
    expect(await occupied()).toBe(1);
    for (const expected of ['rechazado', 'rechazado', 'cancelada']) {
      const started = await pay(household, bookingId);
      expect(started.status).toBe(201);
      const sim = await simulate(started.body.referencia, 'rechazado');
      expect(sim.body.resultado).toBe(expected);
      expect(await state(bookingId)).toBe(expected === 'cancelada' ? 'cancelada' : 'agendada');
    }
    expect(await occupied()).toBe(0);
    expect((await pay(household, bookingId)).status).toBe(409);
  }, 120_000);

  it('PR-34-024 · firma: una notificación con firma inválida → 401; una bien firmada que dice "aprobado" mientras la pasarela sigue pendiente no confirma (manda la consulta S2S, no el cuerpo) [RS-20]', async () => {
    const { household, bookingId } = await bookedHousehold();
    const ref: string = (await pay(household, bookingId)).body.referencia;
    const forged = JSON.stringify({ referencia: ref, resultado: 'aprobado' });

    const bad = await notify(forged, `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`);
    expect(bad.status).toBe(401);
    expect(bad.body.error.codigo).toBe('invalid_signature');
    expect(await state(bookingId)).toBe('agendada');

    const signed = await notify(forged, gateway.sign(forged));
    expect(signed.status).toBe(200);
    expect(signed.body.resultado).toBe('pendiente');
    expect(await state(bookingId)).toBe('agendada');
  }, 120_000);

  it('PR-34-025 · notificación duplicada: la 1.ª confirma y la 2.ª no cambia nada; un solo pago aprobado y un solo evento reserva_confirmada [RS-20]', async () => {
    const { household, bookingId } = await bookedHousehold();
    const ref: string = (await pay(household, bookingId)).body.referencia;
    const { cuerpo: body, firma: signature } = gateway.resolve(ref, 'aprobado');
    expect((await notify(body, signature)).body.resultado).toBe('confirmada');
    expect((await notify(body, signature)).body.resultado).toBe('ya_procesado');
    expect(await count("select count(*)::int as n from public.pago where id_reserva = $1 and estado = 'aprobado'", [bookingId])).toBe(1);
    expect(await count("select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'reserva_confirmada'", [bookingId])).toBe(1);
  }, 120_000);

  it('PR-34-026 · pasarela sin respuesta: 503 pasarela_no_disponible, el intento queda sin_respuesta y la reserva sigue agendada [RS-20, S14]', async () => {
    const { household, bookingId } = await bookedHousehold();
    gateway.setBehavior('sin_respuesta');
    try {
      const res = await pay(household, bookingId);
      expect(res.status).toBe(503);
      expect(res.body.error.codigo).toBe('gateway_unavailable');
    } finally {
      gateway.setBehavior('normal');
    }
    const attempts = await run.pool.query<{ resultado: string }>('select resultado from interno.intento_pago where id_reserva = $1', [bookingId]);
    expect(attempts.rows).toEqual([{ resultado: 'sin_respuesta' }]);
    expect(await state(bookingId)).toBe('agendada');
  }, 120_000);

  it('PR-34-027 · el 4.º intento de la misma reserva → 429 intentos_reserva sin llamar a la pasarela [D-25, S8, RS-12]', async () => {
    const { household, bookingId } = await bookedHousehold();
    for (let i = 0; i < 3; i++) expect((await pay(household, bookingId)).status).toBe(201);
    const spy = vi.spyOn(gateway, 'createSession');
    try {
      const fourth = await pay(household, bookingId);
      expect(fourth.status).toBe(429);
      expect(fourth.body.error.codigo).toBe('booking_attempts_exceeded');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect(await count('select count(*)::int as n from interno.intento_pago where id_reserva = $1', [bookingId])).toBe(3);
  }, 120_000);

  it('PR-34-028 · otro hogar no paga ni ve el pago (404); sin Idempotency-Key → 400; método guardado y tipo juntos → 400 [RS-07, RN-09]', async () => {
    const { household, bookingId } = await bookedHousehold();
    const intruder = await run.factory.household();
    expect((await pay(intruder, bookingId)).status).toBe(404);
    expect((await paymentStatus(intruder, bookingId)).status).toBe(404);

    const noKey = await pay(household, bookingId, null);
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.codigo).toBe('idempotency_key_required');
    expect((await pay(household, bookingId, randomUUID(), { idMetodoPago: randomUUID(), metodoPagoTipo: 'tarjeta_credito' })).status).toBe(400);
    expect(await count('select count(*)::int as n from interno.intento_pago where id_reserva = $1', [bookingId])).toBe(0);
  }, 120_000);

  it('PR-34-029 · nada de tarjetas: ni los pagos ni los intentos de la corrida ni los logs tienen números de 13 a 19 dígitos ni tokens de la pasarela [RS-20, S14, Ley 172-13]', async () => {
    const bookingIds = run.registry.rows('public.reserva');
    expect(bookingIds.length).toBeGreaterThan(0);
    const payments = await run.pool.query('select * from public.pago where id_reserva = any($1::uuid[])', [bookingIds]);
    const attempts = await run.pool.query('select * from interno.intento_pago where id_reserva = any($1::uuid[])', [bookingIds]);
    expect(payments.rows.length).toBeGreaterThan(0);
    expect(lines.length).toBeGreaterThan(0);
    const text = JSON.stringify([payments.rows, attempts.rows, lines]);
    expect(text).not.toMatch(/\d{13,19}/);
    expect(text).not.toContain('tok_sim_');
  }, 120_000);
});
