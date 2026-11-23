import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../../../src/app.js';
import { crearContenedor, type Contenedor } from '../../../src/composition/container.js';
import { loggerNulo } from '../../../src/shared/log.js';
import type { TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Agendar de punta a punto con la app real (CP3.5, "Completo cuando"). */
let run: TestRunContext;
let container: Contenedor;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = crearContenedor(run.config);
  app = crearApp({ casos: container.casos, http: container.http, logger: loggerNulo });
}, 60_000);

const login = async (household: TestHousehold) => {
  const token = (await run.factory.session(household)).accessToken;
  return { token };
};

describe('tickets del hogar (CP3.5)', () => {
  it('PR-35-010 · POST hogar/tickets con tipo problema_servicio con una reserva propia devuelve 201 con codigo TK-6caracteres Crockford, prioridad alta, estado abierto, un mensaje del autor hogar, y evento ticket_abierto en interno.outbox [RF-13, D-38]', async () => {
    const household = await run.factory.household();
    const booking = await run.factory.booking('completada', { household });
    const { token } = await login(household);

    const res = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'problema_servicio',
        idReserva: booking.bookingId,
        descripcion: 'Problema con el servicio',
      });

    expect(res.status).toBe(201);
    expect(res.body.codigo).toMatch(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/);
    // segun TICKET_PRIORITY: problema_servicio -> 'alta'
    expect(res.body.prioridad).toBe('alta');
    expect(res.body.estado).toBe('abierto');
    expect(res.body.mensajes).toBeDefined();
    expect(res.body.mensajes[0].autor).toBe('hogar');
    expect(res.body.mensajes[0].contenido).toBe('Problema con el servicio');

    // Verificar el evento en outbox
    const outboxCount = (await run.pool.query<{ n: number }>(
      "select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'ticket_abierto'",
      [res.body.idTicket],
    )).rows[0]!.n;
    expect(outboxCount).toBe(1);

    // Registrar el ticket para limpiar
    run.registry.addRow('public.ticket_soporte', res.body.idTicket);
  }, 120_000);

  it('PR-35-011 · la prioridad la fija el servidor tipo otro baja; un cuerpo con prioridad alta devuelve 400 [D-38, S5]', async () => {
    const household = await run.factory.household();
    const { token } = await login(household);

    // Probar con tipo 'otro' que deberia dar prioridad 'baja'
    const res = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'otro',
        descripcion: 'Consulta general',
      });

    expect(res.status).toBe(201);
    expect(res.body.prioridad).toBe('baja');
    run.registry.addRow('public.ticket_soporte', res.body.idTicket);

    // Probar que un cuerpo con 'prioridad' es 400 (campo no permitido)
    const resInvalid = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'calidad',
        prioridad: 'alta',
        descripcion: 'Con prioridad explicita',
      });

    expect(resInvalid.status).toBe(400);
    expect(resInvalid.body.error.codigo).toBe('validacion');
  }, 120_000);

  it('PR-35-012 · ticket sobre una reserva de otro hogar devuelve 404 y no se crea ticket en la base para ese hogar [RS-07, S3]', async () => {
    const household1 = await run.factory.household();
    const household2 = await run.factory.household();
    const booking = await run.factory.booking('completada', { household: household1 });

    const { token } = await login(household2);

    const res = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'calidad',
        idReserva: booking.bookingId,
        descripcion: 'Ticket sobre reserva ajena',
      });

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('reserva_no_encontrada');

    // Verificar que no se creo el ticket para el hogar2
    const ticketCount = (await run.pool.query<{ n: number }>(
      'select count(*)::int as n from public.ticket_soporte where id_usuario = $1',
      [household2.profileId],
    )).rows[0]!.n;
    expect(ticketCount).toBe(0);
  }, 120_000);

  it('PR-35-013 · script en la descripcion y en un mensaje se guarda y se devuelve igual como texto con Content-Type JSON [RS-10]', async () => {
    const household = await run.factory.household();
    const { token } = await login(household);

    const scriptContent = '<script>alert(1)</script>';

    // Crear ticket con script en descripcion
    const res = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'calidad',
        descripcion: scriptContent,
      });

    expect(res.status).toBe(201);
    expect(res.body.mensajes[0].contenido).toBe(scriptContent);
    run.registry.addRow('public.ticket_soporte', res.body.idTicket);

    // Agregar mensaje con script
    const resMsg = await request(app)
      .post(`/api/v1/hogar/tickets/${res.body.idTicket}/mensajes`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        contenido: scriptContent,
      });

    expect(resMsg.status).toBe(201);
    expect(resMsg.body.contenido).toBe(scriptContent);
  }, 120_000);

  it('PR-35-014 · GET hogar/tickets lista solo los del hogar otro hogar ve total 0; GET hogar/tickets/id de otro hogar devuelve 404; POST mensajes agrega un mensaje y el detalle trae 2 mensajes en orden [RF-13, RS-07]', async () => {
    const household1 = await run.factory.household();
    const household2 = await run.factory.household();
    const { token: token1 } = await login(household1);
    const { token: token2 } = await login(household2);

    // Crear ticket con hogar1
    const resCreate = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        tipo: 'calidad',
        descripcion: 'Ticket del hogar 1',
      });
    expect(resCreate.status).toBe(201);
    run.registry.addRow('public.ticket_soporte', resCreate.body.idTicket);

    // Listar con hogar1 - ve el ticket
    const resList1 = await request(app)
      .get('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token1}`);
    expect(resList1.status).toBe(200);
    expect(resList1.body.total).toBeGreaterThanOrEqual(1);

    // Listar con hogar2 - no ve tickets
    const resList2 = await request(app)
      .get('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token2}`);
    expect(resList2.status).toBe(200);
    expect(resList2.body.total).toBe(0);

    // Obtener ticket con hogar2 - 404
    const resGet2 = await request(app)
      .get(`/api/v1/hogar/tickets/${resCreate.body.idTicket}`)
      .set('Authorization', `Bearer ${token2}`);
    expect(resGet2.status).toBe(404);
    expect(resGet2.body.error.codigo).toBe('ticket_no_encontrado');
  }, 120_000);

  it('PR-35-016 · POST mensajes agrega un mensaje y el detalle trae 2 mensajes en orden [RF-13, RS-07]', async () => {
    const household = await run.factory.household();
    const { token } = await login(household);

    // Crear ticket
    const resCreate = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'calidad',
        descripcion: 'Primer mensaje',
      });
    expect(resCreate.status).toBe(201);
    run.registry.addRow('public.ticket_soporte', resCreate.body.idTicket);

    // Agregar segundo mensaje
    const resMsg = await request(app)
      .post(`/api/v1/hogar/tickets/${resCreate.body.idTicket}/mensajes`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        contenido: 'Segundo mensaje',
      });
    expect(resMsg.status).toBe(201);

    // Verificar que el detalle trae 2 mensajes en orden
    const resGet = await request(app)
      .get(`/api/v1/hogar/tickets/${resCreate.body.idTicket}`)
      .set('Authorization', `Bearer ${token}`);
    expect(resGet.status).toBe(200);
    expect(resGet.body.mensajes).toHaveLength(2);
    expect(resGet.body.mensajes[0].contenido).toBe('Primer mensaje');
    expect(resGet.body.mensajes[1].contenido).toBe('Segundo mensaje');
  }, 120_000);

  it('PR-35-017 · mensaje a un ticket resuelto devuelve 409 ticket_resuelto [RF-13]', async () => {
    const household = await run.factory.household();
    const { token } = await login(household);

    // Crear ticket
    const resCreate = await request(app)
      .post('/api/v1/hogar/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tipo: 'calidad',
        descripcion: 'Ticket a resolver',
      });
    expect(resCreate.status).toBe(201);
    const ticketId = resCreate.body.idTicket;
    run.registry.addRow('public.ticket_soporte', ticketId);

    // Marcar el ticket como resuelto directamente en la base
    await run.pool.query(
      `update public.ticket_soporte set estado_ticket = 'resuelto' where id_ticket = $1`,
      [ticketId],
    );

    // Intentar agregar mensaje - debe fallar con 409
    const resMsg = await request(app)
      .post(`/api/v1/hogar/tickets/${ticketId}/mensajes`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        contenido: 'Mensaje después de cerrar',
      });
    expect(resMsg.status).toBe(409);
    expect(resMsg.body.error.codigo).toBe('ticket_resuelto');
  }, 120_000);
});

afterAll(async () => {
  // Registrar mensajes del ticket creado
  const ticketIds = run.registry.rows('public.ticket_soporte');
  for (const r of (await run.pool.query<{ id: string }>(
    'select id_mensaje as id from public.mensaje_ticket where id_ticket = any($1::uuid[])',
    [ticketIds],
  )).rows) {
    run.registry.addRow('public.mensaje_ticket', r.id);
  }
  for (const r of (await run.pool.query<{ id: string }>(
    'select id from interno.outbox where id_agregado = any($1::uuid[])',
    [ticketIds],
  )).rows) {
    run.registry.addRow('interno.outbox', r.id);
  }
  // Solo después de registrar todo: cerrar y limpiar la corrida.
  await container?.cerrar();
  await run.finish();
}, 180_000);