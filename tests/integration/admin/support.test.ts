import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount, TestBooking, TestCompany } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Soporte, moderación, intervención e incidencias de punta a punta (CP6.4, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que crearon la API y las pruebas: tickets (con sus mensajes), eventos y reseñas.
  const households = run.registry.rows('public.usuario');
  const tickets = (await run.pool.query<{ id: string }>('select id_ticket as id from public.ticket_soporte where id_usuario = any($1::uuid[])', [households])).rows.map((r) => r.id);
  for (const id of tickets) run.registry.addRow('public.ticket_soporte', id);
  for (const r of (await run.pool.query<{ id: string }>('select id_mensaje as id from public.mensaje_ticket where id_ticket = any($1::uuid[])', [tickets])).rows) run.registry.addRow('public.mensaje_ticket', r.id);
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [[...bookings, ...tickets]])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const auditActions = async (adminId: string, entityId: string) => (await run.pool.query<{ accion: string }>(
  'select accion from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2 order by fecha_creacion', [adminId, entityId])).rows.map((r) => r.accion);

async function review(company: TestCompany, rating: number, comment: string): Promise<{ booking: TestBooking; reviewId: string }> {
  const booking = await run.factory.booking('completada', { company });
  const reviewId = (await run.pool.query<{ id: string }>(
    'insert into public.resena (id_reserva, calificacion, comentario) values ($1, $2, $3) returning id_resena as id', [booking.bookingId, rating, comment])).rows[0]!.id;
  run.registry.addRow('public.resena', reviewId);
  return { booking, reviewId };
}

const reputation = async (c: TestCompany) => (await run.pool.query<{ calificacion_promedio: string; total_resenas: number }>(
  'select calificacion_promedio, total_resenas from public.empresa where id_empresa = $1', [c.companyId])).rows[0]!;

describe('soporte y moderación contra Supabase real', () => {
  it('PR-64-007 · ocultar una reseña cambia el promedio de la empresa y volverla visible lo restaura; el comentario vuelve tal cual, como texto JSON [M-004, RS-10, S15]', async () => {
    const company = await run.factory.certifiedCompany();
    const comment = '<script>alert("hola")</script> & \'comillas\' — ñ';
    await review(company, 5, 'Excelente');
    const bad = await review(company, 1, comment);
    expect(await reputation(company)).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });

    const support = await run.factory.admin('soporte');
    const h = await bearer(support);
    const hidden = await request(app).post(api(`/admin/resenas/${bad.reviewId}/moderar`)).set(h).send({ estado: 'oculta', motivo: 'Lenguaje ofensivo' }); // BACKEND-3 G7: motivo obligatorio
    expect(hidden.status).toBe(200);
    expect(hidden.headers['content-type']).toMatch(/^application\/json/);
    expect(hidden.body).toMatchObject({ estadoModeracion: 'oculta', comentario: comment });
    expect(await reputation(company)).toEqual({ calificacion_promedio: '5.00', total_resenas: 1 });

    expect((await request(app).post(api(`/admin/resenas/${bad.reviewId}/moderar`)).set(h).send({ estado: 'visible', motivo: 'Revisada otra vez' })).status).toBe(200);
    expect(await reputation(company)).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
    expect(await auditActions(support.profileId, bad.reviewId)).toEqual(['moderar_resena', 'moderar_resena']);
  }, 180_000);

  it('PR-64-008 · ticket de un hogar: soporte lo asigna (en_proceso), responde (respondido, ticket_respondido, el hogar ve a soporte) y lo resuelve; todo en la bitácora [RF-13, §7.3, S15]', async () => {
    const household = await run.factory.household();
    const opened = await request(app).post(api('/hogar/tickets')).set(await bearer(household)).send({ tipo: 'cobro_incorrecto', descripcion: 'Me cobraron dos veces' });
    expect(opened.status).toBe(201);
    const ticketId: string = opened.body.idTicket;

    const support = await run.factory.admin('soporte');
    const h = await bearer(support);
    const assigned = await request(app).post(api(`/admin/tickets/${ticketId}/asignar`)).set(h).send({});
    expect(assigned.body).toMatchObject({ estado: 'en_proceso', idAdministradorAsignado: support.profileId, abiertoPor: 'hogar' });
    expect((await request(app).post(api(`/admin/tickets/${ticketId}/mensajes`)).set(h).send({ contenido: 'Ya lo revisamos' })).status).toBe(201);
    const seen = await request(app).get(api(`/hogar/tickets/${ticketId}`)).set(await bearer(household));
    expect(seen.body.estado).toBe('respondido');
    expect(seen.body.mensajes.map((m: { autor: string }) => m.autor)).toEqual(['hogar', 'soporte']);
    const events = (await run.pool.query<{ tipo_evento: string }>("select tipo_evento from interno.outbox where id_agregado = $1 and tipo_evento = 'ticket_respondido'", [ticketId])).rows;
    expect(events).toHaveLength(1);

    const resolved = await request(app).post(api(`/admin/tickets/${ticketId}/resolver`)).set(h).send({ resolucion: 'Se reembolsó el cobro doble' });
    expect(resolved.body).toMatchObject({ estado: 'resuelto', resolucion: 'Se reembolsó el cobro doble', fechaResolucion: expect.any(String) });
    expect((await request(app).post(api(`/admin/tickets/${ticketId}/mensajes`)).set(h).send({ contenido: 'Tarde' })).status).toBe(409);
    expect(await auditActions(support.profileId, ticketId)).toEqual(['asignar_ticket', 'responder_ticket', 'resolver_ticket']);
  }, 180_000);

  it('PR-64-009 · cancelar por intervención una reserva en camino libera el cupo y reembolsa el 100 %; finanzas no puede (403); en ejecución → 409 [§7.1, §7.4, S2, S9, S15]', async () => {
    const booking = await run.factory.booking('en_camino', { priceCents: 160_000 });
    const operations = await run.factory.admin('operaciones');
    const finance = await run.factory.admin('finanzas');
    expect((await request(app).post(api(`/admin/reservas/${booking.bookingId}/cancelar`)).set(await bearer(finance)).send({ motivo: 'No puedo' })).status).toBe(403);

    const res = await request(app).post(api(`/admin/reservas/${booking.bookingId}/cancelar`)).set(await bearer(operations)).send({ motivo: 'La empresa no llegó' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ idReserva: booking.bookingId, estado: 'cancelada', reembolsoCentavos: 160_000 });
    const occupied = (await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [booking.slotId])).rows[0]!.cupos_ocupados;
    expect(occupied).toBe(0);
    const pay = (await run.pool.query<{ estado: string; monto_reembolsado: string }>('select estado, monto_reembolsado from public.pago where id_reserva = $1', [booking.bookingId])).rows[0]!;
    expect(pay).toEqual({ estado: 'reembolsado', monto_reembolsado: '1600.00' });
    expect(await auditActions(operations.profileId, booking.bookingId)).toEqual(['cancelar_reserva']);

    const running = await run.factory.booking('en_ejecucion');
    expect((await request(app).post(api(`/admin/reservas/${running.bookingId}/cancelar`)).set(await bearer(operations)).send({ motivo: 'Tarde' })).status).toBe(409);
  }, 180_000);

  it('PR-64-010 · incidencias: soporte las lista por estado y las resuelve (fecha de resolución) con bitácora [RF-13, S15]', async () => {
    const booking = await run.factory.booking('en_camino');
    const incidentId = (await run.pool.query<{ id: string }>(
      `insert into public.incidencia (id_reserva, id_personal, tipo_incidencia, descripcion) values ($1, $2, 'cliente_ausente', 'Nadie abre')
       returning id_incidencia as id`, [booking.bookingId, booking.staffProfileId])).rows[0]!.id;
    run.registry.addRow('public.incidencia', incidentId);
    const support = await run.factory.admin('soporte');
    const h = await bearer(support);

    const open = await request(app).get(api('/admin/incidencias')).set(h).query({ estado: 'abierta', limite: 50 });
    expect(open.status).toBe(200);
    const resolved = await request(app).patch(api(`/admin/incidencias/${incidentId}`)).set(h).send({ estado: 'resuelta' });
    expect(resolved.body).toMatchObject({ idIncidencia: incidentId, estado: 'resuelta', fechaResolucion: expect.any(String), personal: { idPersonal: booking.staffProfileId } });
    expect(await auditActions(support.profileId, incidentId)).toEqual(['cambiar_estado_incidencia']);
  }, 180_000);

  it('PR-121-034 · la empresa del ticket sale del responsable o de la reserva (null sin ninguna) y coincide con el filtro idEmpresa [BE-004]', async () => {
    const support = await run.factory.admin('soporte');
    const h = await bearer(support);
    const household = await run.factory.household();
    const company = await run.factory.certifiedCompany();
    const booking = await run.factory.booking('confirmada', { household, company });

    // (a) Ticket de un responsable → trae su empresa
    const openedByManager = await request(app).post(api('/admin/tickets')).set(h).send({
      tipo: 'otro', prioridad: 'baja', asunto: 'Consulta', mensaje: 'Pregunta del responsable',
      idResponsable: company.manager.profileId, motivo: 'PR-121-034: ticket de responsable',
    });
    expect(openedByManager.status).toBe(201);
    const managerTicketId = openedByManager.body.idTicket;
    run.registry.addRow('public.ticket_soporte', managerTicketId);
    expect(openedByManager.body.empresa).toMatchObject({
      idEmpresa: company.companyId,
      nombreComercial: expect.any(String),
    });

    // (b) Ticket de un hogar con una reserva de la empresa X → trae X
    const openedByHousehold = await request(app).post(api('/admin/tickets')).set(h).send({
      tipo: 'cobro_incorrecto', prioridad: 'alta', asunto: 'Cobro', mensaje: 'Doblado',
      idUsuario: household.profileId, idReserva: booking.bookingId, motivo: 'PR-121-034: ticket con reserva',
    });
    expect(openedByHousehold.status).toBe(201);
    const householdTicketWithBookingId = openedByHousehold.body.idTicket;
    run.registry.addRow('public.ticket_soporte', householdTicketWithBookingId);
    expect(openedByHousehold.body.empresa).toMatchObject({
      idEmpresa: company.companyId,
      nombreComercial: expect.any(String),
    });

    // (c) Ticket de un hogar sin reserva → null
    const openedByHouseholdSimple = await request(app).post(api('/admin/tickets')).set(h).send({
      tipo: 'calidad', prioridad: 'media', asunto: 'Consulta', mensaje: 'Pregunta',
      idUsuario: household.profileId, motivo: 'PR-121-034: ticket sin reserva',
    });
    expect(openedByHouseholdSimple.status).toBe(201);
    const householdTicketNoBookingId = openedByHouseholdSimple.body.idTicket;
    run.registry.addRow('public.ticket_soporte', householdTicketNoBookingId);
    expect(openedByHouseholdSimple.body.empresa).toBe(null);

    // (d) GET /admin/tickets?idEmpresa=<X> incluye exactamente los tickets cuyo campo empresa es X
    const list = await request(app).get(api('/admin/tickets')).set(h).query({ idEmpresa: company.companyId });
    expect(list.status).toBe(200);
    const ids = list.body.elementos.map((t: { idTicket: string }) => t.idTicket);
    expect(ids).toEqual(expect.arrayContaining([managerTicketId, householdTicketWithBookingId]));
    expect(ids).not.toContain(householdTicketNoBookingId);
    // Todo lo que devuelve el filtro trae esa misma empresa en `empresa` (el filtro y el campo usan la misma regla).
    for (const t of list.body.elementos as Array<{ empresa: { idEmpresa: string } | null }>) expect(t.empresa?.idEmpresa).toBe(company.companyId);
    // La lista (sin filtro) trae el mismo dato para el ticket sin empresa.
    const all = await request(app).get(api('/admin/tickets')).set(h).query({ codigo: openedByHouseholdSimple.body.codigo });
    expect(all.status).toBe(200);
    expect(all.body.elementos).toHaveLength(1);
    expect(all.body.elementos[0]).toMatchObject({ idTicket: householdTicketNoBookingId, empresa: null });
  }, 240_000);

  it('PR-123-019 · GET /admin/resenas incluye resumen con promedio y total calculados sobre el mismo filtro [BE-013]', async () => {
    const company = await run.factory.certifiedCompany();
    const support = await bearer(await run.factory.admin('soporte'));

    // Crear reseñas con calificaciones conocidas
    const booking1 = await run.factory.booking('completada', { company });
    const booking2 = await run.factory.booking('completada', { company });
    const booking3 = await run.factory.booking('completada', { company });
    await run.factory.review(booking1, 5, { comment: 'Excelente' });
    await run.factory.review(booking2, 3, { comment: 'Regular' });
    await run.factory.review(booking3, 4, { comment: 'Bueno' });

    // Sin filtro: promedio de 5, 3, 4 = 4.00, total 3
    const all = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId });
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(3);
    expect(all.body.resumen).toEqual({ promedio: 4, total: 3 });

    // Con filtro de calificación = 5: promedio 5, total 1
    const onlyFive = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId, calificacion: 5 });
    expect(onlyFive.status).toBe(200);
    expect(onlyFive.body.elementos).toHaveLength(1);
    expect(onlyFive.body.elementos[0].calificacion).toBe(5);
    expect(onlyFive.body.resumen).toEqual({ promedio: 5, total: 1 });

    // Con filtro de calificación = 2 (sin resultados): promedio null, total 0
    const none = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId, calificacion: 2 });
    expect(none.status).toBe(200);
    expect(none.body.elementos).toHaveLength(0);
    expect(none.body.total).toBe(0);
    expect(none.body.resumen).toEqual({ promedio: null, total: 0 });

    // pagina/limite no cambian el resumen
    const firstPage = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId, pagina: 1, limite: 2 });
    expect(firstPage.body.total).toBe(3);
    expect(firstPage.body.resumen).toEqual({ promedio: 4, total: 3 });
    const secondPage = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId, pagina: 2, limite: 2 });
    expect(secondPage.body.total).toBe(3);
    expect(secondPage.body.resumen).toEqual({ promedio: 4, total: 3 });
  }, 180_000);
});
