import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestCompany } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Agenda y cupos de punta a punta (CP4.3, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Cupos creados por la API en las empresas de la corrida (los de la fábrica ya están registrados).
  const companies = run.registry.rows('public.empresa');
  for (const r of (await run.pool.query<{ id: string }>('select id_cupo as id from public.cupo where id_empresa = any($1::uuid[])', [companies])).rows) {
    run.registry.addRow('public.cupo', r.id);
  }
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (c: TestCompany) => ({ Authorization: `Bearer ${(await run.factory.session(c.manager)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;
const DAY = 86_400_000;
/** Una franja a `days` días desde ahora, a una hora fija, de 3 horas. */
const range = (days: number, hour = 13) => {
  const start = new Date(Date.now() + days * DAY);
  start.setUTCHours(hour, 0, 0, 0);
  return { inicio: start.toISOString(), fin: new Date(start.getTime() + 3 * 3_600_000).toISOString() };
};

describe('agenda y cupos contra Supabase real', () => {
  it('PR-43-010 · crear, listar, editar y borrar cupos; una franja exacta repetida → 409; un cupo pasado → 400 [RF-04, S9]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const created = await request(app).post(api('/empresa/cupos')).set(h).send({ ...range(3), capacidad: 2 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ capacidad: 2, ocupados: 0, libres: 2, reservas: 0 });
    const slotId: string = created.body.idCupo;
    const dup = await request(app).post(api('/empresa/cupos')).set(h).send({ ...range(3), capacidad: 1 });
    expect(dup.status).toBe(409);
    expect(dup.body.error.codigo).toBe('duplicate_slot');
    expect((await request(app).post(api('/empresa/cupos')).set(h).send({ ...range(-1), capacidad: 1 })).status).toBe(400);

    const listed = await request(app).get(api('/empresa/cupos')).set(h);
    expect(listed.body.elementos.map((s: { idCupo: string }) => s.idCupo)).toContain(slotId);
    expect((await request(app).patch(api(`/empresa/cupos/${slotId}`)).set(h).send({ capacidad: 4, ...range(4) })).body).toMatchObject({ capacidad: 4, inicio: range(4).inicio });
    expect((await request(app).delete(api(`/empresa/cupos/${slotId}`)).set(h)).status).toBe(204);
    expect((await request(app).delete(api(`/empresa/cupos/${slotId}`)).set(h)).status).toBe(404);
  }, 120_000);

  it('PR-43-011 · con reservas: la capacidad no baja de los ocupados (409), no se cambia el horario (409) ni se borra (409); otra empresa recibe 404 [S9, RN-10, S3]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const slot = await run.factory.slot(company, { capacity: 3 });
    await run.factory.booking('confirmada', { company, slot });
    await run.factory.booking('confirmada', { company, slot });
    const h = await auth(company);
    const below = await request(app).patch(api(`/empresa/cupos/${slot.slotId}`)).set(h).send({ capacidad: 1 });
    expect(below.status).toBe(409);
    expect(below.body.error.codigo).toBe('capacity_below_occupied');
    expect((await request(app).patch(api(`/empresa/cupos/${slot.slotId}`)).set(h).send({ capacidad: 2 })).body).toMatchObject({ capacidad: 2, ocupados: 2, libres: 0 });
    const moved = await request(app).patch(api(`/empresa/cupos/${slot.slotId}`)).set(h).send(range(9));
    expect(moved.status).toBe(409);
    expect(moved.body.error.codigo).toBe('slot_has_bookings');
    const removed = await request(app).delete(api(`/empresa/cupos/${slot.slotId}`)).set(h);
    expect(removed.status).toBe(409);
    expect(removed.body.error.codigo).toBe('slot_has_bookings');
    const intruder = await auth(other);
    expect((await request(app).patch(api(`/empresa/cupos/${slot.slotId}`)).set(intruder).send({ capacidad: 9 })).status).toBe(404);
    expect((await request(app).delete(api(`/empresa/cupos/${slot.slotId}`)).set(intruder)).status).toBe(404);
  }, 120_000);

  it('PR-43-012 · la agenda coincide con la disponibilidad que ve el hogar: mismos cupos futuros y mismos lugares libres; trae las reservas en curso y las confirmadas sin personal [RF-08, CP3.1]', async () => {
    const company = await run.factory.certifiedCompany();
    const category = await run.factory.category();
    await run.factory.offerService(company, category, 150_000);
    const h = await auth(company);
    const busy = await run.factory.slot(company, { capacity: 2, startsAt: new Date(range(2).inicio) });
    // La fábrica deja la confirmada sin personal: queda pendiente de asignar.
    const unassigned = await run.factory.booking('confirmada', { company, slot: busy });
    const empty = await request(app).post(api('/empresa/cupos')).set(h).send({ ...range(4), capacidad: 3 });
    expect(empty.status).toBe(201);

    const schedule = await request(app).get(api('/empresa/agenda')).set(h).query({ vista: 'semana' });
    expect(schedule.status).toBe(200);
    const scheduleFree = Object.fromEntries(schedule.body.cupos.map((s: { idCupo: string; libres: number }) => [s.idCupo, s.libres]));
    expect(scheduleFree).toEqual({ [busy.slotId]: 1, [empty.body.idCupo]: 3 });
    const busyInSchedule = schedule.body.cupos.find((s: { idCupo: string }) => s.idCupo === busy.slotId);
    expect(busyInSchedule.reservas.map((b: { idReserva: string }) => b.idReserva)).toEqual([unassigned.bookingId]);
    expect(schedule.body.sinAsignar.map((b: { idReserva: string }) => b.idReserva)).toEqual([unassigned.bookingId]);

    const household = await run.factory.household();
    const token = (await run.factory.session(household)).accessToken;
    const seen = await request(app).get(api(`/hogar/empresas/${company.companyId}/cupos`)).set('Authorization', `Bearer ${token}`)
      .query({ categoria: category, desde: schedule.body.desde, hasta: schedule.body.hasta });
    expect(seen.status).toBe(200);
    const householdFree = Object.fromEntries(seen.body.elementos.map((s: { idCupo: string; capacidadLibre: number }) => [s.idCupo, s.capacidadLibre]));
    expect(householdFree).toEqual(scheduleFree);
  }, 120_000);
});
