import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestBooking, TestCompany } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Métricas, pagos, reseñas y tickets de la empresa de punta a punta (CP4.5, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Tickets (sus mensajes se borran en cascada) y eventos creados por la API.
  const companies = run.registry.rows('public.empresa');
  const bookings = run.registry.rows('public.reserva');
  const tickets = (await run.pool.query<{ id: string }>(
    `select t.id_ticket as id from public.ticket_soporte t
      where t.id_reserva = any($2::uuid[])
         or t.id_responsable in (select id_responsable from public.responsable_empresa where id_empresa = any($1::uuid[]))`,
    [companies, bookings])).rows.map((r) => r.id);
  for (const id of tickets) run.registry.addRow('public.ticket_soporte', id);
  for (const r of (await run.pool.query<{ id: string }>('select id_mensaje as id from public.mensaje_ticket where id_ticket = any($1::uuid[])', [tickets])).rows) run.registry.addRow('public.mensaje_ticket', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [[...tickets, ...bookings]])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (c: TestCompany) => ({ Authorization: `Bearer ${(await run.factory.session(c.manager)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;
/** Rango que cubre las reservas de la fábrica (en los próximos días). */
const RANGE = () => ({ desde: new Date(Date.now() - 86_400_000).toISOString(), hasta: new Date(Date.now() + 30 * 86_400_000).toISOString() });
const setMoney = (b: TestBooking, commission: number, net: number) =>
  run.pool.query('update public.pago set comision_poppins = $2, monto_neto = $3 where id_reserva = $1', [b.bookingId, commission, net]);

describe('métricas, pagos, reseñas y tickets de la empresa contra Supabase real', () => {
  it('PR-45-010 · los totales cuadran con los pagos de la fábrica: bruto, neto, comisión, ticket promedio, servicios por categoría, puntualidad y recompra [CP4.5, A4]', async () => {
    const company = await run.factory.certifiedCompany();
    const ana = await run.factory.household();
    const luis = await run.factory.household();
    const a1 = await run.factory.booking('completada', { company, household: ana, priceCents: 100_000 });
    const a2 = await run.factory.booking('completada', { company, household: ana, priceCents: 200_000 });
    const l1 = await run.factory.booking('completada', { company, household: luis, priceCents: 300_000 });
    const confirmed = await run.factory.booking('confirmada', { company, priceCents: 50_000 });
    await run.factory.booking('agendada', { company, priceCents: 999_900 }); // sin pago: no cuenta
    await setMoney(a1, 150, 850);
    await setMoney(a2, 300, 1700);
    await setMoney(l1, 450, 2550);
    await setMoney(confirmed, 75, 425);
    // Una llegada tarde: después de la hora agendada + 15 minutos.
    await run.pool.query("update public.reserva set hora_llegada_real = fecha_hora + interval '1 hour', hora_inicio_real = fecha_hora + interval '1 hour', hora_fin_real = fecha_hora + interval '3 hours' where id_reserva = $1", [l1.bookingId]);

    const res = await request(app).get(api('/empresa/metricas')).set(await auth(company)).query(RANGE());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ingresosBrutosCentavos: 650_000, ingresosNetosCentavos: 552_500, comisionCentavos: 97_500, reembolsadoCentavos: 0,
      reservasPagadas: 4, ticketPromedioCentavos: 162_500, toleranciaPuntualidadMinutos: 15,
      puntualidad: { medidas: 3, aTiempo: 2 },
      recompra: { hogares: 2, hogaresQueRepiten: 1, tasa: 0.5 },
    });
    expect(res.body.serviciosPorCategoria).toEqual([expect.objectContaining({ completados: 3 })]);
  }, 120_000);

  it('PR-45-011 · las métricas se descargan en CSV y los pagos se listan con su comisión, neto y estado de liquidación (filtrable) [CP4.5, P6]', async () => {
    const company = await run.factory.certifiedCompany();
    const b = await run.factory.booking('completada', { company, priceCents: 120_000 });
    await setMoney(b, 180, 1020);
    const h = await auth(company);
    const csv = await request(app).get(api('/empresa/metricas')).set(h).query({ ...RANGE(), formato: 'csv' });
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.headers['content-disposition']).toMatch(/attachment/);
    expect(csv.text).toContain('"ingresos_brutos_centavos","",120000');

    const payments = await request(app).get(api('/empresa/pagos')).set(h);
    expect(payments.body).toMatchObject({ total: 1, elementos: [{ idReserva: b.bookingId, montoCobradoCentavos: 120_000, comisionCentavos: 18_000, netoCentavos: 102_000, estadoLiquidacion: 'por_liquidar' }] });
    expect((await request(app).get(api('/empresa/pagos')).set(h).query({ estadoLiquidacion: 'liquidada' })).body.total).toBe(0);
  }, 120_000);

  it('PR-45-012 · reseñas: la empresa ve las suyas y reporta una (pasa a reportada); otra vez → 409; una de otra empresa → 404 [CP4.5, RS-07, S3]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const booking = await run.factory.booking('completada', { company });
    const reviewId = await run.factory.review(booking, 2, { comment: 'Llegaron tarde' });
    const h = await auth(company);
    const list = await request(app).get(api('/empresa/resenas')).set(h);
    expect(list.body.elementos).toEqual([expect.objectContaining({ idResena: reviewId, calificacion: 2, estadoModeracion: 'visible' })]);
    expect((await request(app).post(api(`/empresa/resenas/${reviewId}/reportar`)).set(await auth(other))).status).toBe(404);
    expect((await request(app).post(api(`/empresa/resenas/${reviewId}/reportar`)).set(h)).status).toBe(204);
    expect((await run.pool.query('select estado_moderacion from public.resena where id_resena = $1', [reviewId])).rows[0]).toEqual({ estado_moderacion: 'reportada' });
    const again = await request(app).post(api(`/empresa/resenas/${reviewId}/reportar`)).set(h);
    expect(again.status).toBe(409);
    expect(again.body.error.codigo).toBe('review_not_reportable');
  }, 120_000);

  it('PR-45-013 · tickets: la empresa ve los suyos y los que abrió un hogar sobre sus reservas, responde como empresa; otra empresa recibe 404; con una reserva ajena no abre [§6.5, RF-13, S3]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const household = await run.factory.household();
    const booking = await run.factory.booking('completada', { company, household });
    const foreignBooking = await run.factory.booking('completada', { company: other });
    const h = await auth(company);

    const own = await request(app).post(api('/empresa/tickets')).set(h).send({ tipo: 'cobro_incorrecto', idReserva: booking.bookingId, descripcion: 'La liquidación no cuadra' });
    expect(own.status).toBe(201);
    expect(own.body).toMatchObject({ prioridad: 'alta', mensajes: [{ autor: 'empresa' }] });
    expect((await request(app).post(api('/empresa/tickets')).set(h).send({ tipo: 'otro', idReserva: foreignBooking.bookingId, descripcion: 'x' })).status).toBe(404);

    const householdToken = (await run.factory.session(household)).accessToken;
    const fromHousehold = await request(app).post(api('/hogar/tickets')).set('Authorization', `Bearer ${householdToken}`)
      .send({ tipo: 'calidad', idReserva: booking.bookingId, descripcion: 'Quedó una habitación sin limpiar' });
    expect(fromHousehold.status).toBe(201);

    const list = await request(app).get(api('/empresa/tickets')).set(h);
    expect(list.body.elementos.map((t: { idTicket: string }) => t.idTicket).sort()).toEqual([own.body.idTicket, fromHousehold.body.idTicket].sort());
    const reply = await request(app).post(api(`/empresa/tickets/${fromHousehold.body.idTicket}/mensajes`)).set(h).send({ contenido: 'Lo revisamos hoy mismo' });
    expect(reply.status).toBe(201);
    expect(reply.body.autor).toBe('empresa');
    const seenByHousehold = await request(app).get(api(`/hogar/tickets/${fromHousehold.body.idTicket}`)).set('Authorization', `Bearer ${householdToken}`);
    expect(seenByHousehold.body.mensajes.map((m: { autor: string }) => m.autor)).toEqual(['hogar', 'empresa']);
    expect((await request(app).get(api(`/empresa/tickets/${own.body.idTicket}`)).set(await auth(other))).status).toBe(404);
  }, 120_000);

  it('PR-45-014 · una reseña reportada sigue contando en la reputación y deja de contar solo cuando el administrador la oculta (requiere M-004 aplicada) [CP4.5]', async () => {
    const company = await run.factory.certifiedCompany();
    const good = await run.factory.booking('completada', { company });
    const bad = await run.factory.booking('completada', { company });
    await run.factory.review(good, 5);
    const badReview = await run.factory.review(bad, 1);
    const reputation = async () => (await run.pool.query<{ calificacion_promedio: string; total_resenas: number }>(
      'select calificacion_promedio, total_resenas from public.empresa where id_empresa = $1', [company.companyId])).rows[0]!;
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
    expect((await request(app).post(api(`/empresa/resenas/${badReview}/reportar`)).set(await auth(company))).status).toBe(204);
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
    await run.pool.query("update public.resena set estado_moderacion = 'oculta' where id_resena = $1", [badReview]);
    expect(await reputation()).toEqual({ calificacion_promedio: '5.00', total_resenas: 1 });
  }, 120_000);
});
