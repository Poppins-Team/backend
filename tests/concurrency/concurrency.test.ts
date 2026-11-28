import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createContainer, type Container } from '../../src/composition/container.js';
import type { SimulatedGateway } from '../../src/infrastructure/adapters/simulated-gateway.js';
import { nullLogger } from '../../src/shared/log.js';
import type { TestAccount, TestBooking, TestCompany, TestHousehold, TestSlot, TestStaff } from '../support/factories.js';
import { startTestRun, type TestRunContext } from '../support/test-run-context.js';

/**
 * Concurrencia contra Supabase real (CP8.2, S9). "Dos workers sobre la misma outbox" ya lo prueba PR-72-007
 * (tests/integration/worker/outbox-worker.test.ts) con la outbox real.
 */
let run: TestRunContext;
let container: Container;
let gateway: SimulatedGateway;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  gateway = container.adapters.gateway;
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que crearon la API y las pruebas y la fábrica no conoce, en el orden de CLEANUP_ORDER.
  const bookings = run.registry.rows('public.reserva');
  const ids = async (sql: string) => (await run.pool.query<{ id: string }>(sql, [bookings])).rows.map((r) => r.id);
  for (const id of await ids('select id from interno.intento_pago where id_reserva = any($1::uuid[])')) run.registry.addRow('interno.intento_pago', id);
  for (const id of await ids('select id from interno.outbox where id_agregado = any($1::uuid[])')) run.registry.addRow('interno.outbox', id);
  for (const id of await ids('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])')) run.registry.addRow('public.seguimiento', id);
  for (const id of await ids('select id_pago as id from public.pago where id_reserva = any($1::uuid[])')) run.registry.addRow('public.pago', id);
  await container?.close();
  await run.finish();
}, 240_000);

const bearer = async (account: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(account)).accessToken}` });
const count = async (sql: string, params: unknown[]) => (await run.pool.query<{ n: number }>(sql, params)).rows[0]!.n;

interface Offer { company: TestCompany; category: string; slot: TestSlot }
async function offer(capacity: number): Promise<Offer> {
  const company = await run.factory.certifiedCompany();
  const category = await run.factory.category();
  await run.factory.offerService(company, category, 150_000);
  const slot = await run.factory.slot(company, { capacity });
  return { company, category, slot };
}
async function book(household: TestHousehold, o: Offer) {
  const res = await request(app).post('/api/v1/hogar/reservas').set(await bearer(household)).set('Idempotency-Key', randomUUID())
    .send({ idEmpresa: o.company.companyId, idCategoria: o.category, idCupo: o.slot.slotId, idDireccion: household.addressId });
  if (res.status === 201) run.registry.addRow('public.reserva', res.body.idReserva);
  return res;
}

/** Personal verificado con la categoría de la reserva y horario de 06:00 a 20:00 todos los días. */
async function qualifiedStaff(company: TestCompany, booking: TestBooking): Promise<TestStaff> {
  const staff = await run.factory.verifiedStaff(company);
  const category = (await run.pool.query<{ id_categoria: string }>('select id_categoria from public.reserva where id_reserva = $1', [booking.bookingId])).rows[0]!.id_categoria;
  await run.pool.query('insert into public.personal_categoria (id_personal, id_categoria) values ($1, $2)', [staff.profileId, category]);
  await run.pool.query(
    "insert into public.horario_personal (id_personal, dia, hora_inicio, hora_fin) select $1, d, '06:00', '20:00' from generate_series(1, 7) d", [staff.profileId]);
  return staff;
}

describe('concurrencia contra Supabase real (CP8.2)', () => {
  it('PR-82-001 · 20 hogares a la vez por el último cupo → exactamente 1 reserva y 19 respuestas 409 cupo_no_disponible; cupos_ocupados queda en 1 [S9, RS-13, RN-10]', async () => {
    const o = await offer(1);
    const households = await Promise.all(Array.from({ length: 20 }, () => run.factory.household()));
    for (const h of households) await run.factory.session(h); // sesiones antes de la carrera
    const results = await Promise.all(households.map((h) => book(h, o)));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(19);
    for (const r of results.filter((x) => x.status === 409)) expect(r.body.error.codigo).toBe('slot_unavailable');
    expect(await count('select cupos_ocupados as n from public.cupo where id_cupo = $1', [o.slot.slotId])).toBe(1);
    expect(await count('select count(*)::int as n from public.reserva where id_cupo = $1', [o.slot.slotId])).toBe(1);
  }, 300_000);

  it('PR-82-002 · la misma notificación aprobada llega dos veces a la vez: un solo pago aprobado, una sola confirmación y un solo evento reserva_confirmada [S9, S14, RS-20]', async () => {
    const o = await offer(3);
    const household = await run.factory.household();
    const booked = await book(household, o);
    expect(booked.status).toBe(201);
    const bookingId: string = booked.body.idReserva;
    const started = await request(app).post(`/api/v1/hogar/reservas/${bookingId}/pago`).set(await bearer(household))
      .set('Idempotency-Key', randomUUID()).send({ metodoPagoTipo: 'tarjeta_credito' });
    expect(started.status).toBe(201);
    const { cuerpo: body, firma: signature } = gateway.resolve(started.body.referencia, 'aprobado');
    const notify = () => request(app).post('/api/v1/pagos/notificacion').set('Content-Type', 'application/json').set('x-pasarela-firma', signature).send(body);

    const [a, b] = await Promise.all([notify(), notify()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.body.resultado, b.body.resultado].sort()).toEqual(['confirmada', 'ya_procesado']);
    expect((await run.pool.query<{ estado_reserva: string }>('select estado_reserva from public.reserva where id_reserva = $1', [bookingId])).rows[0]!.estado_reserva).toBe('confirmada');
    expect(await count("select count(*)::int as n from public.pago where id_reserva = $1 and estado = 'aprobado'", [bookingId])).toBe(1);
    expect(await count("select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'reserva_confirmada'", [bookingId])).toBe(1);
  }, 180_000);

  it('PR-82-003 · el mismo personal asignado a la vez a dos reservas del mismo horario: gana una (200) y la otra recibe 409 personal_ocupado [S9, RS-13, RN-04]', async () => {
    const company = await run.factory.certifiedCompany();
    const startsAt = new Date(Date.now() + 7 * 86_400_000);
    startsAt.setUTCHours(14, 0, 0, 0); // 10:00 en Santo Domingo: dentro del horario del personal
    const slot = await run.factory.slot(company, { startsAt, capacity: 3 });
    const first = await run.factory.booking('confirmada', { company, slot });
    const second = await run.factory.booking('confirmada', { company, slot });
    const staff = await qualifiedStaff(company, first);
    await run.pool.query('insert into public.personal_categoria (id_personal, id_categoria) select $1, id_categoria from public.reserva where id_reserva = $2 on conflict do nothing',
      [staff.profileId, second.bookingId]);
    const h = await bearer(company.manager);
    const assign = (b: TestBooking) => request(app).post(`/api/v1/empresa/reservas/${b.bookingId}/asignar`).set(h).send({ idPersonal: staff.profileId });

    const results = await Promise.all([assign(first), assign(second)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.codigo).toBe('staff_busy');
    expect(await count('select count(*)::int as n from public.reserva where id_personal = $1', [staff.profileId])).toBe(1);
    expect(await count("select count(*)::int as n from interno.outbox where id_agregado = any($1::uuid[]) and tipo_evento = 'personal_asignado'",
      [[first.bookingId, second.bookingId]])).toBe(1);
  }, 180_000);
});
