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

  it('PR-122-025 · GET /empresa/tickets filtra por estado y q (código parcial, nombre legible del tipo, literal), total real y sin tickets de otra empresa [BE-010]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const h = await auth(company);
    const ho = await auth(other);
    const open = (headers: Record<string, string>, tipo: string, idReserva: string) =>
      request(app).post(api('/empresa/tickets')).set(headers).send({ tipo, idReserva, descripcion: 'Prueba de filtros' });
    const billing = await open(h, 'cobro_incorrecto', (await run.factory.booking('completada', { company })).bookingId);
    const quality = await open(h, 'calidad', (await run.factory.booking('completada', { company })).bookingId);
    const foreign = await open(ho, 'cobro_incorrecto', (await run.factory.booking('completada', { company: other })).bookingId);
    expect([billing.status, quality.status, foreign.status]).toEqual([201, 201, 201]);
    // El ticket de calidad pasa a resuelto (por base: el estado lo mueve el soporte, no la empresa).
    await run.pool.query("update public.ticket_soporte set estado_ticket = 'resuelto' where id_ticket = $1", [quality.body.idTicket]);
    const get = (query: Record<string, string | number>, headers = h) => request(app).get(api('/empresa/tickets')).set(headers).query(query);
    const ids = (res: { body: { elementos: Array<{ idTicket: string }> } }) => res.body.elementos.map((t) => t.idTicket).sort();

    expect(ids(await get({}))).toEqual([billing.body.idTicket, quality.body.idTicket].sort());
    const byState = await get({ estado: 'resuelto' });
    expect(ids(byState)).toEqual([quality.body.idTicket]);
    expect(byState.body.total).toBe(1);
    expect((await get({ estado: 'abierto', limite: 1 })).body).toMatchObject({ total: 1, limite: 1 });
    expect((await get({ estado: 'respondido' })).body.total).toBe(0);

    // Por código: completo, parcial y en minúsculas.
    expect(ids(await get({ q: billing.body.codigo }))).toEqual([billing.body.idTicket]);
    expect(ids(await get({ q: billing.body.codigo.toLowerCase() }))).toEqual([billing.body.idTicket]);
    expect(ids(await get({ q: billing.body.codigo.slice(-4) }))).toContain(billing.body.idTicket);
    // Por nombre legible del tipo (sin tildes ni mayúsculas).
    expect(ids(await get({ q: 'cobro' }))).toEqual([billing.body.idTicket]);
    expect(ids(await get({ q: 'COBRO inc' }))).toEqual([billing.body.idTicket]);
    expect(ids(await get({ q: 'Calidad' }))).toEqual([quality.body.idTicket]);
    // Combinados.
    expect(ids(await get({ q: 'calidad', estado: 'resuelto' }))).toEqual([quality.body.idTicket]);
    expect((await get({ q: 'calidad', estado: 'abierto' })).body.total).toBe(0);
    // Literal: los comodines no traen todo.
    for (const q of ['%', '_', '%%', 'a\\']) expect((await get({ q })).body.total, `q=${q}`).toBe(0);
    // Aislamiento: la otra empresa solo ve el suyo con cualquier combinación, y la primera nunca ve el ajeno.
    expect(ids(await get({ q: 'cobro' }, ho))).toEqual([foreign.body.idTicket]);
    expect(ids(await get({ estado: 'abierto' }, ho))).toEqual([foreign.body.idTicket]);
    expect(ids(await get({ q: foreign.body.codigo }))).toEqual([]);
  }, 180_000);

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

  /** Tres pagos de una empresa en fechas distintas (días 3, 5 y 7), más uno de otra empresa que ningún filtro debe mostrar. */
  async function paymentsAt() {
    const company = await run.factory.certifiedCompany();
    const day = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); d.setUTCHours(14, 0, 0, 0); return d; };
    const mk = async (company_: TestCompany, n: number) => run.factory.booking('completada', { company: company_, slot: await run.factory.slot(company_, { startsAt: day(n) }) });
    const b3 = await mk(company, 3);
    const b5 = await mk(company, 5);
    const b7 = await mk(company, 7);
    const foreign = await mk(await run.factory.certifiedCompany(), 5);
    for (const b of [b3, b5, b7, foreign]) await setMoney(b, 100, 900);
    return { company, h: await auth(company), day, b3, b5, b7, foreign };
  }
  const idsOf = (res: { body: { elementos: Array<{ idReserva: string }> } }) => res.body.elementos.map((p) => p.idReserva).sort();

  it('PR-122-011 · q busca por fragmento del código sin distinguir mayúsculas y nunca trae pagos de otra empresa [BE-009]', async () => {
    const { h, b3, b5, b7, foreign } = await paymentsAt();
    const byFull = await request(app).get(api('/empresa/pagos')).set(h).query({ q: b5.code });
    expect(byFull.status).toBe(200);
    expect(idsOf(byFull)).toEqual([b5.bookingId]);
    expect(byFull.body.total).toBe(1);
    const lower = await request(app).get(api('/empresa/pagos')).set(h).query({ q: b5.code.toLowerCase() });
    expect(idsOf(lower)).toEqual([b5.bookingId]);
    // El prefijo común de la corrida trae los tres de la empresa y ninguno de la otra (aunque su código comparta el prefijo).
    const prefix = b5.code.slice(0, b5.code.lastIndexOf('-') + 1);
    expect(foreign.code.startsWith(prefix)).toBe(true);
    const all = await request(app).get(api('/empresa/pagos')).set(h).query({ q: prefix });
    expect(idsOf(all)).toEqual([b3.bookingId, b5.bookingId, b7.bookingId].sort());
    expect(all.body.total).toBe(3);
  }, 180_000);

  it('PR-122-012 · desde incluye y hasta excluye sobre la fecha de la reserva, y total sigue el filtro [BE-009]', async () => {
    const { h, day, b3, b5, b7 } = await paymentsAt();
    const get = (query: Record<string, string>) => request(app).get(api('/empresa/pagos')).set(h).query(query);
    // desde = fecha exacta de b5 (incluida), hasta = fecha exacta de b7 (excluida) → solo b5.
    const range = await get({ desde: day(5).toISOString(), hasta: day(7).toISOString() });
    expect(range.status).toBe(200);
    expect(idsOf(range)).toEqual([b5.bookingId]);
    expect(range.body.total).toBe(1);
    expect(idsOf(await get({ desde: day(5).toISOString() }))).toEqual([b5.bookingId, b7.bookingId].sort());
    expect(idsOf(await get({ hasta: day(5).toISOString() }))).toEqual([b3.bookingId]);
  }, 180_000);

  it('PR-122-013 · q trata %, _ y la barra invertida como texto literal: no devuelven todos los pagos (q de 1 carácter es 400) [BE-009]', async () => {
    const { h } = await paymentsAt();
    for (const q of ['%%', '__', 'a%', '\\\\']) {
      const res = await request(app).get(api('/empresa/pagos')).set(h).query({ q });
      expect(res.status, `q=${q}`).toBe(200);
      expect(res.body.total, `q=${q}`).toBe(0);
      expect(res.body.elementos).toEqual([]);
    }
  }, 180_000);

  it('PR-122-014 · q, desde/hasta y estadoLiquidacion se combinan y total sigue los tres filtros [BE-009]', async () => {
    const { h, day, b3, b5, b7 } = await paymentsAt();
    await run.pool.query("update public.pago set estado_liquidacion = 'liquidada' where id_reserva = any($1::uuid[])", [[b3.bookingId, b5.bookingId]]);
    const get = (query: Record<string, string>) => request(app).get(api('/empresa/pagos')).set(h).query(query);
    const prefix = b5.code.slice(0, b5.code.lastIndexOf('-') + 1);
    const both = await get({ q: prefix, desde: day(4).toISOString(), hasta: day(8).toISOString(), estadoLiquidacion: 'liquidada' });
    expect(idsOf(both)).toEqual([b5.bookingId]);
    expect(both.body.total).toBe(1);
    const pending = await get({ q: prefix, desde: day(4).toISOString(), hasta: day(8).toISOString(), estadoLiquidacion: 'por_liquidar' });
    expect(idsOf(pending)).toEqual([b7.bookingId]);
    expect(pending.body.total).toBe(1);
  }, 180_000);

  /** Empresa con cinco reseñas: 5, 3, 1, una oculta de 2 (no cuenta) y una reportada de 4 (sí cuenta); más una reseña de otra empresa. */
  async function reviewedCompany() {
    const company = await run.factory.certifiedCompany();
    const stranger = await run.factory.certifiedCompany();
    const make = async (c: TestCompany, rating: number, status: 'visible' | 'oculta' = 'visible') =>
      run.factory.review(await run.factory.booking('completada', { company: c }), rating, { comment: `r${rating}`, status });
    const five = await make(company, 5);
    const three = await make(company, 3);
    const one = await make(company, 1);
    const hidden = await make(company, 2, 'oculta');
    const reported = await make(company, 4);
    await run.pool.query("update public.resena set estado_moderacion = 'reportada' where id_resena = $1", [reported]);
    await make(stranger, 1);
    return { company, h: await auth(company), five, three, one, hidden, reported };
  }

  it('PR-123-004 · resumen cuenta visibles y reportadas (no ocultas), cuadra con la empresa y la lista sigue trayendo todas [BE-012]', async () => {
    const { company, h } = await reviewedCompany();
    const res = await request(app).get(api('/empresa/resenas')).set(h);
    expect(res.status).toBe(200);
    // 5, 3, 1 y 4 cuentan (promedio 13/4 = 3.25); la oculta de 2 no.
    expect(res.body.resumen).toEqual({ promedio: 3.25, total: 4, porEstrellas: { 1: 1, 2: 0, 3: 1, 4: 1, 5: 1 } });
    expect(Object.values(res.body.resumen.porEstrellas as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(res.body.resumen.total);
    const row = (await run.pool.query<{ calificacion_promedio: string; total_resenas: number }>(
      'select calificacion_promedio, total_resenas from public.empresa where id_empresa = $1', [company.companyId])).rows[0]!;
    expect(res.body.resumen.total).toBe(row.total_resenas);
    expect(res.body.resumen.promedio).toBe(Number(row.calificacion_promedio));
    // La lista incluye también la oculta, con su estado, y ninguna de la otra empresa.
    expect(res.body.total).toBe(5);
    expect(res.body.elementos).toHaveLength(5);
    expect(res.body.elementos.map((r: { estadoModeracion: string }) => r.estadoModeracion).sort()).toEqual(['oculta', 'reportada', 'visible', 'visible', 'visible']);
  }, 180_000);

  it('PR-123-005 · calificacion filtra la lista y su total pero el resumen no cambia (varias calificaciones y una sola) [BE-012]', async () => {
    const { h, one, hidden } = await reviewedCompany();
    const wholeSummary = { promedio: 3.25, total: 4, porEstrellas: { 1: 1, 2: 0, 3: 1, 4: 1, 5: 1 } };
    const low = await request(app).get(api('/empresa/resenas')).set(h).query({ calificacion: [1, 2] });
    expect(low.status).toBe(200);
    expect(low.body.elementos.map((r: { idResena: string }) => r.idResena).sort()).toEqual([one, hidden].sort());
    expect(low.body.total).toBe(2);
    expect(low.body.resumen).toEqual(wholeSummary);
    const single = await request(app).get(api('/empresa/resenas')).set(h).query({ calificacion: 5 });
    expect(single.body.total).toBe(1);
    expect(single.body.resumen).toEqual(wholeSummary);
    // Paginar tampoco cambia el resumen.
    const paged = await request(app).get(api('/empresa/resenas')).set(h).query({ limite: 2, pagina: 2 });
    expect(paged.body.elementos).toHaveLength(2);
    expect(paged.body.resumen).toEqual(wholeSummary);
  }, 180_000);

  it('PR-123-006 · orden por calificación ascendente o descendente (desempata por fecha) y por defecto la más reciente primero [BE-012]', async () => {
    const { h, five, three, one, hidden, reported } = await reviewedCompany();
    const ids = async (query: Record<string, string>) =>
      ((await request(app).get(api('/empresa/resenas')).set(h).query(query)).body.elementos as Array<{ idResena: string }>).map((r) => r.idResena);
    expect(await ids({ orden: 'calificacion', direccion: 'desc' })).toEqual([five, reported, three, hidden, one]);
    expect(await ids({ orden: 'calificacion', direccion: 'asc' })).toEqual([one, hidden, three, reported, five]);
    // Creadas en el orden five, three, one, hidden, reported: por defecto la última creada va primero.
    expect(await ids({})).toEqual([reported, hidden, one, three, five]);
    expect(await ids({ orden: 'fecha', direccion: 'asc' })).toEqual([five, three, one, hidden, reported]);
  }, 180_000);

  it('PR-123-007 · una empresa sin reseñas devuelve resumen en cero con las cinco claves y otra empresa nunca aparece [BE-012]', async () => {
    const empty = await run.factory.certifiedCompany();
    await run.factory.review(await run.factory.booking('completada'), 5, { comment: 'de otra empresa' });
    const res = await request(app).get(api('/empresa/resenas')).set(await auth(empty));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ elementos: [], total: 0, resumen: { promedio: 0, total: 0, porEstrellas: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } });
  }, 180_000);
  it('PR-123-024 · resumen.netoPorLiquidarCentavos = neto de pagos elegibles − cargos + abonos (sin liquidados, no aprobados, no completados ni anulados), igual con cualquier filtro y igual al total de la liquidación [BE-014]', async () => {
    const finance = { Authorization: `Bearer ${(await run.factory.session(await run.factory.admin('finanzas'))).accessToken}` };
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const h = await auth(company);
    const eligibleA = await run.factory.booking('completada', { company });
    const eligibleB = await run.factory.booking('completada', { company });
    const settled = await run.factory.booking('completada', { company });
    const confirmed = await run.factory.booking('confirmada', { company });
    const refused = await run.factory.booking('completada', { company });
    const foreign = await run.factory.booking('completada', { company: other });
    await setMoney(eligibleA, 150, 850);
    await setMoney(eligibleB, 300, 1700);
    await setMoney(settled, 90, 500);
    await setMoney(confirmed, 45, 300);
    await setMoney(refused, 60, 400);
    await setMoney(foreign, 999, 9999);
    await run.pool.query("update public.pago set estado_liquidacion = 'liquidada', fecha_liquidacion = now() where id_reserva = $1", [settled.bookingId]);
    await run.pool.query("update public.pago set estado = 'rechazado' where id_reserva = $1", [refused.bookingId]);

    const adjust = async (body: Record<string, unknown>) => {
      const res = await request(app).post(api('/admin/ajustes')).set(finance).send(body);
      expect(res.status).toBe(201);
      run.registry.addRow('public.ajuste_financiero', res.body.idAjuste);
      return res.body.idAjuste as string;
    };
    await adjust({ idEmpresa: company.companyId, tipo: 'cargo', montoCentavos: 10_000, motivo: 'Cargo de prueba BE-014' });
    await adjust({ idEmpresa: company.companyId, tipo: 'abono', montoCentavos: 4_000, motivo: 'Abono de prueba BE-014' });
    const voided = await adjust({ idEmpresa: company.companyId, tipo: 'cargo', montoCentavos: 99_900, motivo: 'Cargo que se anula' });
    expect((await request(app).post(api(`/admin/ajustes/${voided}/anular`)).set(finance).send({ motivo: 'Creado por error' })).status).toBe(200);
    await adjust({ idEmpresa: other.companyId, tipo: 'cargo', montoCentavos: 77_700, motivo: 'Cargo de otra empresa' });

    // (850 + 1700) pesos = 255000 centavos − 10000 de cargo + 4000 de abono.
    const expected = 255_000 - 10_000 + 4_000;
    const pending = async (query: Record<string, string | number> = {}) => (await request(app).get(api('/empresa/pagos')).set(h).query(query)).body.resumen.netoPorLiquidarCentavos;
    expect(await pending()).toBe(expected);
    // No depende de ningún filtro ni de la paginación.
    expect(await pending({ estadoLiquidacion: 'liquidada' })).toBe(expected);
    expect(await pending({ q: eligibleA.code })).toBe(expected);
    expect(await pending({ q: 'no-existe-este-codigo' })).toBe(expected);
    expect(await pending({ desde: new Date(Date.now() + 365 * 86_400_000).toISOString() })).toBe(expected);
    expect(await pending({ limite: 1, pagina: 2 })).toBe(expected);

    // Es lo mismo que calcula la liquidación de esos pagos (la regla es una sola).
    const settlement = await request(app).post(api('/admin/liquidaciones')).set(finance).send({ idsPago: [eligibleA.paymentId, eligibleB.paymentId] });
    expect(settlement.status).toBe(200);
    expect(settlement.body.empresas).toEqual([expect.objectContaining({ idEmpresa: company.companyId, totalCentavos: expected })]);
    // Ya liquidado: no queda nada pendiente. La otra empresa conserva lo suyo (solo su cargo, negativo).
    expect(await pending()).toBe(0);
    expect((await request(app).get(api('/empresa/pagos')).set(await auth(other))).body.resumen.netoPorLiquidarCentavos).toBe(999_900 - 77_700);
  }, 240_000);

  it('PR-123-025 · una empresa con solo cargos pendientes devuelve un neto por liquidar negativo y sin nada pendiente devuelve 0 [BE-014]', async () => {
    const finance = { Authorization: `Bearer ${(await run.factory.session(await run.factory.admin('finanzas'))).accessToken}` };
    const company = await run.factory.certifiedCompany();
    const empty = await run.factory.certifiedCompany();
    const res = await request(app).post(api('/admin/ajustes')).set(finance).send({ idEmpresa: company.companyId, tipo: 'cargo', montoCentavos: 3_000, motivo: 'Solo cargo BE-014' });
    expect(res.status).toBe(201);
    run.registry.addRow('public.ajuste_financiero', res.body.idAjuste);
    expect((await request(app).get(api('/empresa/pagos')).set(await auth(company))).body.resumen).toEqual({ netoPorLiquidarCentavos: -3_000 });
    expect((await request(app).get(api('/empresa/pagos')).set(await auth(empty))).body.resumen).toEqual({ netoPorLiquidarCentavos: 0 });
  }, 180_000);
});
