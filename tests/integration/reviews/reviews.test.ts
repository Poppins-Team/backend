import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestBooking, TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Reseñar de punta a punta (CP3.6, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Las reseñas creadas por la API y sus eventos se registran antes de limpiar (las etiquetas se borran en cascada).
  const bookingIds = run.registry.rows('public.reserva');
  const reviews = (await run.pool.query<{ id: string }>('select id_resena as id from public.resena where id_reserva = any($1::uuid[])', [bookingIds])).rows.map((r) => r.id);
  for (const id of reviews) run.registry.addRow('public.resena', id);
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [reviews])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (h: TestHousehold) => ({ Authorization: `Bearer ${(await run.factory.session(h)).accessToken}` });
const review = async (h: TestHousehold, b: TestBooking, body: object) =>
  request(app).post(`/api/v1/hogar/reservas/${b.bookingId}/resena`).set(await auth(h)).send(body);
const reputation = async (companyId: string) => (await run.pool.query<{ calificacion_promedio: string; total_resenas: number }>(
  'select calificacion_promedio, total_resenas from public.empresa where id_empresa = $1', [companyId])).rows[0]!;

describe('reseñas contra Supabase real', () => {
  it('PR-36-010 · reseñar una reserva completada → 201 con etiquetas; el promedio y el total de la empresa cambian (trigger) y se encola resena_recibida [RF-07, RN-02]', async () => {
    const household = await run.factory.household();
    const company = await run.factory.certifiedCompany();
    const earlier = await run.factory.booking('completada', { company });
    await run.factory.review(earlier, 3);
    expect(await reputation(company.companyId)).toEqual({ calificacion_promedio: '3.00', total_resenas: 1 });

    const booking = await run.factory.booking('completada', { household, company });
    const res = await review(household, booking, { calificacion: 5, comentario: 'Muy puntuales', etiquetas: ['puntual', 'amable'] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      idReserva: booking.bookingId, empresa: { idEmpresa: company.companyId }, calificacion: 5, comentario: 'Muy puntuales',
      etiquetas: ['puntual', 'amable'], estadoModeracion: 'visible',
    });
    expect(await reputation(company.companyId)).toEqual({ calificacion_promedio: '4.00', total_resenas: 2 });
    const events = await run.pool.query("select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'resena_recibida'", [res.body.idResena]);
    expect(events.rows[0]).toEqual({ n: 1 });
    expect((await run.pool.query('select estado_reserva from public.reserva where id_reserva = $1', [booking.bookingId])).rows[0]).toEqual({ estado_reserva: 'completada' });
  }, 120_000);

  it('PR-36-011 · una segunda reseña de la misma reserva (también en paralelo) → 409 "ya reseñada" y queda una sola [RN-02, S9]', async () => {
    const household = await run.factory.household();
    const booking = await run.factory.booking('completada', { household });
    const [a, b] = await Promise.all([review(household, booking, { calificacion: 4 }), review(household, booking, { calificacion: 2 })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const again = await review(household, booking, { calificacion: 1 });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ codigo: 'already_reviewed', mensaje: 'La reserva ya fue reseñada' });
    expect((await run.pool.query('select count(*)::int as n from public.resena where id_reserva = $1', [booking.bookingId])).rows[0]).toEqual({ n: 1 });
  }, 120_000);

  it('PR-36-012 · reseñar una reserva no completada → 409 reserva_no_completada; una de otro hogar → 404 [RN-02, RS-07, S3]', async () => {
    const household = await run.factory.household();
    for (const state of ['confirmada', 'en_ejecucion'] as const) {
      const booking = await run.factory.booking(state, { household });
      const res = await review(household, booking, { calificacion: 5 });
      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('booking_not_completed');
    }
    const foreign = await run.factory.booking('completada');
    expect((await review(household, foreign, { calificacion: 5 })).status).toBe(404);
    expect((await run.pool.query('select count(*)::int as n from public.resena where id_reserva = $1', [foreign.bookingId])).rows[0]).toEqual({ n: 0 });
  }, 120_000);

  it('PR-36-013 · validación: calificación fuera de 1–5, etiqueta fuera del enum o repetida → 400; un comentario con <script> se guarda y devuelve como texto [S5, RS-10]', async () => {
    const household = await run.factory.household();
    const booking = await run.factory.booking('completada', { household });
    for (const body of [{ calificacion: 0 }, { calificacion: 6 }, { calificacion: 4.5 }, { calificacion: 5, etiquetas: ['rapido'] }, { calificacion: 5, etiquetas: ['amable', 'amable'] }]) {
      expect((await review(household, booking, body)).status).toBe(400);
    }
    const script = '<script>alert(1)</script>';
    const res = await review(household, booking, { calificacion: 4, comentario: script });
    expect(res.status).toBe(201);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.comentario).toBe(script);
  }, 120_000);

  it('PR-36-014 · GET /hogar/resenas lista solo las reseñas del hogar; otro hogar ve total 0 [RF-07, RS-07]', async () => {
    const household = await run.factory.household();
    const booking = await run.factory.booking('completada', { household });
    const created = await review(household, booking, { calificacion: 5, etiquetas: ['eficiente'] });
    expect(created.status).toBe(201);
    const mine = await request(app).get('/api/v1/hogar/resenas').set(await auth(household));
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ total: 1, pagina: 1, limite: 20 });
    expect(mine.body.elementos.map((r: { idResena: string }) => r.idResena)).toEqual([created.body.idResena]);
    const other = await run.factory.household();
    expect((await request(app).get('/api/v1/hogar/resenas').set(await auth(other))).body.total).toBe(0);
  }, 120_000);
});
