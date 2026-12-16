import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G7 contra la base local: tickets, incidencias y avisos desde el administrador (PB-46 y PB-47). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que crearon la API y el worker y que el registro no conoce: eventos de los tickets, incidencias y avisos.
  const aggregates = [...run.registry.rows('public.ticket_soporte'), ...run.registry.rows('public.incidencia'), ...notices];
  const ids = async (sql: string, list: unknown[]) => (await run.pool.query<{ id: string }>(sql, list)).rows.map((r) => r.id);
  for (const id of await ids('select id from interno.outbox where id_agregado = any($1::uuid[])', [aggregates])) run.registry.addRow('interno.outbox', id);
  // Un aviso a un rol llega también a cuentas que no son de la corrida: se borran por la marca de la corrida.
  for (const id of await ids("select id_notificacion as id from public.notificacion where tipo_evento = 'aviso_administrador' and mensaje like $1", [`%${run.runId}%`])) {
    run.registry.addRow('public.notificacion', id);
  }
  await container?.close();
  await run.finish();
}, 180_000);

const notices: string[] = [];
const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });

interface AuditRow { accion: string; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null }
const auditOf = async (entity: string, id: string) => (await run.pool.query<AuditRow>(
  `select accion, valor_anterior, valor_nuevo, motivo from public.bitacora_auditoria
    where entidad_afectada = $1 and id_entidad_afectada = $2 order by fecha_creacion`, [entity, id])).rows;
const createdBy = async (table: 'ticket_soporte' | 'incidencia', column: 'id_ticket' | 'id_incidencia', id: string) =>
  (await run.pool.query<{ creado_por_administrador: string | null }>(`select creado_por_administrador from public.${table} where ${column} = $1`, [id])).rows[0]!.creado_por_administrador;
const hoursBetween = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000;

describe('BACKEND-3 · G7 tickets, incidencias y avisos', () => {
  it('PR-147-001 · PB-46 · ticket a nombre de un hogar y de un responsable; reabrir; cambiar la prioridad recalcula el SLA [BACKEND-3 G7.1, G7.2]', async () => {
    const adminAccount = await run.factory.admin('soporte');
    const support = await bearer(adminAccount);
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const household = await run.factory.household();
    const booking = await run.factory.booking('confirmada', { household });
    const company = await run.factory.certifiedCompany();
    const otherBooking = await run.factory.booking('confirmada');

    // Horas de SLA conocidas para la prueba; se restauran al final (los archivos corren de a uno).
    const previous = (await request(app).get(api('/admin/configuracion')).set(superadmin)).body.slaHoras as Record<string, number | null>;
    expect((await request(app).patch(api('/admin/configuracion')).set(superadmin).send({ slaHoras: { alta: 8, baja: 48 } })).status).toBe(200);
    try {
      const body = { tipo: 'cobro_incorrecto', prioridad: 'baja', asunto: 'Cobro doble', mensaje: 'El hogar llamó: le cobraron dos veces', motivo: 'El hogar no puede entrar a la app' };
      // A nombre del hogar, con su reserva: la prioridad la elige el administrador (cobro_incorrecto sería alta).
      const opened = await request(app).post(api('/admin/tickets')).set(support).send({ ...body, idUsuario: household.profileId, idReserva: booking.bookingId });
      expect(opened.status).toBe(201);
      run.registry.addRow('public.ticket_soporte', opened.body.idTicket);
      const ticketId: string = opened.body.idTicket;
      expect(opened.body).toMatchObject({
        tipo: 'cobro_incorrecto', prioridad: 'baja', estado: 'abierto', abiertoPor: 'hogar', idUsuario: household.profileId, idResponsable: null, idReserva: booking.bookingId,
      });
      expect(opened.body.mensajes).toEqual([expect.objectContaining({ autor: 'hogar', contenido: 'Cobro doble\n\nEl hogar llamó: le cobraron dos veces' })]);
      expect(hoursBetween(opened.body.fechaCreacion, opened.body.slaVencimiento)).toBeCloseTo(48, 3);
      expect(await createdBy('ticket_soporte', 'id_ticket', ticketId)).toBe(adminAccount.profileId);
      expect(await auditOf('ticket_soporte', ticketId)).toEqual([expect.objectContaining({ accion: 'crear_ticket', motivo: 'El hogar no puede entrar a la app' })]);
      // El hogar lo ve como suyo.
      expect((await request(app).get(api(`/hogar/tickets/${ticketId}`)).set(await bearer(household))).status).toBe(200);

      // A nombre del responsable: el ticket es de la empresa.
      const forCompany = await request(app).post(api('/admin/tickets')).set(support).send({ ...body, tipo: 'otro', prioridad: 'alta', idResponsable: company.manager.profileId });
      expect(forCompany.status).toBe(201);
      run.registry.addRow('public.ticket_soporte', forCompany.body.idTicket);
      expect(forCompany.body).toMatchObject({ abiertoPor: 'empresa', idResponsable: company.manager.profileId, idUsuario: null, prioridad: 'alta' });
      expect(hoursBetween(forCompany.body.fechaCreacion, forCompany.body.slaVencimiento)).toBeCloseTo(8, 3);
      expect((await request(app).get(api(`/empresa/tickets/${forCompany.body.idTicket as string}`)).set(await bearer(company.manager))).status).toBe(200);

      // Reserva ajena, hogar o responsable inexistentes: 404 sin ticket.
      const missing = '00000000-0000-4000-8000-00000000f7f7';
      expect((await request(app).post(api('/admin/tickets')).set(support).send({ ...body, idUsuario: household.profileId, idReserva: otherBooking.bookingId })).body.error.codigo).toBe('booking_not_found');
      expect((await request(app).post(api('/admin/tickets')).set(support).send({ ...body, idUsuario: missing })).body.error.codigo).toBe('household_not_found');
      expect((await request(app).post(api('/admin/tickets')).set(support).send({ ...body, idResponsable: missing })).body.error.codigo).toBe('manager_not_found');
      // Un hogar no abre solicitudes de categoría (DEC-17), tampoco a través del administrador.
      expect((await request(app).post(api('/admin/tickets')).set(support).send({ ...body, tipo: 'solicitud_categoria', idUsuario: household.profileId })).status).toBe(400);

      // Cambiar la prioridad recalcula el vencimiento desde la creación.
      const changed = await request(app).patch(api(`/admin/tickets/${ticketId}`)).set(support).send({ prioridad: 'alta', motivo: 'El cobro afecta a varias reservas' });
      expect(changed.status).toBe(200);
      expect(changed.body).toMatchObject({ prioridad: 'alta', tipo: 'cobro_incorrecto' });
      expect(hoursBetween(changed.body.fechaCreacion, changed.body.slaVencimiento)).toBeCloseTo(8, 3);
      const edited = (await auditOf('ticket_soporte', ticketId)).find((a) => a.accion === 'editar_ticket')!;
      expect(edited).toMatchObject({ motivo: 'El cobro afecta a varias reservas' });
      expect(JSON.parse(edited.valor_anterior!)).toMatchObject({ prioridad: 'baja' });
      expect(JSON.parse(edited.valor_nuevo!)).toMatchObject({ prioridad: 'alta' });
      // Prioridad sin horas de SLA: el vencimiento queda vacío.
      expect((await request(app).patch(api(`/admin/tickets/${ticketId}`)).set(support).send({ prioridad: 'media', motivo: 'Se bajó la urgencia' })).body.slaVencimiento)
        .toBe(previous.media === null ? null : expect.any(String));

      // Reabrir: solo un ticket resuelto.
      expect((await request(app).post(api(`/admin/tickets/${ticketId}/reabrir`)).set(support).send({ motivo: 'Sigue sin resolverse' })).body.error.codigo).toBe('ticket_not_resolved');
      expect((await request(app).post(api(`/admin/tickets/${ticketId}/resolver`)).set(support).send({ resolucion: 'Se reembolsó el cobro doble' })).status).toBe(200);
      expect((await request(app).patch(api(`/admin/tickets/${ticketId}`)).set(support).send({ prioridad: 'alta', motivo: 'Cambio tardío' })).status).toBe(409);
      const reopened = await request(app).post(api(`/admin/tickets/${ticketId}/reabrir`)).set(support).send({ motivo: 'El hogar dice que el cobro sigue' });
      expect(reopened.status).toBe(200);
      expect(reopened.body).toMatchObject({ estado: 'abierto', resolucion: null, fechaResolucion: null });
      const reopenAudit = (await auditOf('ticket_soporte', ticketId)).find((a) => a.accion === 'reabrir_ticket')!;
      expect(reopenAudit).toMatchObject({ motivo: 'El hogar dice que el cobro sigue' });
      expect(JSON.parse(reopenAudit.valor_anterior!)).toEqual({ estado: 'resuelto', resolucion: 'Se reembolsó el cobro doble' });
    } finally {
      await request(app).patch(api('/admin/configuracion')).set(superadmin).send({ slaHoras: { alta: previous.alta ?? null, baja: previous.baja ?? null } });
    }
  }, 240_000);

  it('PR-147-002 · G7 · incidencia a nombre del personal de la reserva: las mismas reglas que el personal, con creado_por_administrador y bitácora [BACKEND-3 G7.3]', async () => {
    const adminAccount = await run.factory.admin('operaciones');
    const operations = await bearer(adminAccount);
    const onTheWay = await run.factory.booking('en_camino');
    const company = await run.factory.certifiedCompany();
    // Confirmada con personal asignado: todavía no salió, así que no admite incidencia.
    const confirmed = await run.factory.booking('confirmada', { company, staff: await run.factory.verifiedStaff(company) });
    const unassigned = await run.factory.booking('agendada');
    const body = { tipo: 'acceso_denegado', descripcion: 'Nadie abre la puerta del edificio', motivo: 'El personal llamó porque no tiene datos' };

    const created = await request(app).post(api('/admin/incidencias')).set(operations).send({ ...body, idReserva: onTheWay.bookingId });
    expect(created.status).toBe(201);
    run.registry.addRow('public.incidencia', created.body.idIncidencia);
    expect(created.body).toMatchObject({ idReserva: onTheWay.bookingId, tipo: 'acceso_denegado', estado: 'abierta', personal: { idPersonal: onTheWay.staffProfileId } });
    expect(await createdBy('incidencia', 'id_incidencia', created.body.idIncidencia)).toBe(adminAccount.profileId);
    expect(await auditOf('incidencia', created.body.idIncidencia)).toEqual([expect.objectContaining({ accion: 'crear_incidencia', motivo: body.motivo })]);
    const event = await run.pool.query("select 1 from interno.outbox where id_agregado = $1 and tipo_evento = 'incidencia_reportada'", [created.body.idIncidencia]);
    expect(event.rowCount).toBe(1);

    expect((await request(app).post(api('/admin/incidencias')).set(operations).send({ ...body, idReserva: confirmed.bookingId })).body.error.codigo).toBe('incident_not_allowed');
    expect((await request(app).post(api('/admin/incidencias')).set(operations).send({ ...body, idReserva: unassigned.bookingId })).body.error.codigo).toBe('staff_not_assigned');
    expect((await request(app).post(api('/admin/incidencias')).set(operations).send({ ...body, idReserva: '00000000-0000-4000-8000-00000000f7f7' })).status).toBe(404);
  }, 120_000);

  it('PR-147-003 · PB-47 · aviso manual a un usuario, a una empresa y a un rol: llega a la bandeja de cada destinatario [BACKEND-3 G7.5]', async () => {
    const adminAccount = await run.factory.admin('soporte');
    const support = await bearer(adminAccount);
    const household = await run.factory.household();
    const bystander = await run.factory.household();
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);

    const send = async (extra: Record<string, unknown>, title: string) => {
      const res = await request(app).post(api('/admin/notificaciones')).set(support)
        .send({ titulo: title, mensaje: `Mensaje de prueba ${run.runId}`, motivo: 'Aviso de la prueba de integración', ...extra });
      expect(res.status, JSON.stringify(res.body)).toBe(202);
      notices.push(res.body.idAviso);
      const outbox = (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = $1', [res.body.idAviso])).rows.map((r) => r.id);
      expect(outbox).toHaveLength(1);
      expect(await container.internal.worker.processOutbox(outbox)).toMatchObject({ published: 1 });
      expect(await auditOf('notificacion', res.body.idAviso)).toEqual([expect.objectContaining({ accion: 'enviar_aviso', motivo: 'Aviso de la prueba de integración' })]);
      return res.body as { idAviso: string };
    };
    const inbox = async (a: TestAccount) => {
      const res = await request(app).get(api('/notificaciones')).set(await bearer(a));
      expect(res.status).toBe(200);
      return (res.body.elementos as { tipo: string; mensaje: string }[]).filter((n) => n.tipo === 'aviso_administrador').map((n) => n.mensaje);
    };

    await send({ destino: 'usuario', idDestino: household.profileId }, 'Para el hogar');
    await send({ destino: 'empresa', idDestino: company.companyId }, 'Para la empresa');
    await send({ destino: 'rol', rol: 'personal' }, 'Para el personal');

    const text = (title: string) => `${title}: Mensaje de prueba ${run.runId}`;
    expect(await inbox(household)).toEqual([text('Para el hogar')]);
    expect(await inbox(company.manager)).toEqual([text('Para la empresa')]);
    expect(await inbox(staff)).toEqual([text('Para el personal')]);
    expect(await inbox(bystander)).toEqual([]);

    // Cuenta o empresa inexistente: 404 sin evento.
    const missing = await request(app).post(api('/admin/notificaciones')).set(support)
      .send({ titulo: 'Nadie', mensaje: 'No llega', destino: 'empresa', idDestino: '00000000-0000-4000-8000-00000000f7f7', motivo: 'Aviso de la prueba de integración' });
    expect(missing.body.error.codigo).toBe('company_not_found');
  }, 180_000);

  it('PR-147-004 · G7 · adenda: GET /admin/empresas/{id} trae banco, número de cuenta enmascarado y logo (nunca el número completo) [G7]', async () => {
    const operations = await bearer(await run.factory.admin('operaciones'));
    const company = await run.factory.certifiedCompany();
    await run.pool.query("update public.empresa set banco = 'Banco de Prueba', numero_cuenta = '000123456789' where id_empresa = $1", [company.companyId]);
    const res = await request(app).get(api(`/admin/empresas/${company.companyId}`)).set(operations);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ banco: 'Banco de Prueba', numeroCuentaEnmascarado: '•••• 6789', logoUrl: null });
    expect(JSON.stringify(res.body)).not.toContain('000123456789');
  }, 60_000);
});
