import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount, TestBooking, TestCompany, TestSlot } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** B4 (ORDEN-CC-BACKEND-2): suspensión de empresa y de personal con reservas vivas, reservas atrasadas y SLA. */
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
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.seguimiento', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const state = async (b: TestBooking) => (await run.pool.query<{ estado_reserva: string; requiere_revision: boolean; motivo_revision: string | null }>(
  'select estado_reserva, requiere_revision, motivo_revision from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!;
async function slotAt(company: TestCompany, days: number): Promise<TestSlot> {
  const startsAt = new Date(Date.now() + days * 86_400_000);
  startsAt.setUTCHours(14, 0, 0, 0);
  return run.factory.slot(company, { startsAt });
}

describe('B4 · suspensión con reservas vivas', () => {
  it('PR-134-001 · PB-15 · suspender una empresa con reservas: sin política → 409 con la lista; cancelar cancela las confirmadas; mantener deja operar solo las anteriores [DEC-04]', async () => {
    const admin = await bearer(await run.factory.admin('superadmin'));
    const cancelCo = await run.factory.certifiedCompany();
    const keepCo = await run.factory.certifiedCompany();
    const toCancel = await run.factory.booking('confirmada', { company: cancelCo, slot: await slotAt(cancelCo, 4) });
    const kept = await run.factory.booking('confirmada', { company: keepCo, slot: await slotAt(keepCo, 4) });

    const refused = await request(app).post(api(`/admin/empresas/${cancelCo.companyId}/suspender`)).set(admin).send({ motivo: 'Quejas repetidas' });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ codigo: 'company_has_active_bookings' });
    expect(refused.body.error.detalles.reservas).toHaveLength(1);
    expect((await request(app).post(api(`/admin/empresas/${cancelCo.companyId}/suspender`)).set(admin).send({ motivo: 'Quejas repetidas', politicaReservas: 'otra' })).status).toBe(400);

    const cancelled = await request(app).post(api(`/admin/empresas/${cancelCo.companyId}/suspender`)).set(admin).send({ motivo: 'Quejas repetidas', politicaReservas: 'cancelar' });
    expect(cancelled.status).toBe(200);
    expect((await state(toCancel)).estado_reserva).toBe('cancelada');

    const suspended = await request(app).post(api(`/admin/empresas/${keepCo.companyId}/suspender`)).set(admin).send({ motivo: 'Documentos vencidos', politicaReservas: 'mantener' });
    expect(suspended.status).toBe(200);
    expect((await state(kept)).estado_reserva).toBe('confirmada');
    const staff = await run.factory.verifiedStaff(keepCo);
    const category = (await run.pool.query<{ id_categoria: string }>('select id_categoria from public.reserva where id_reserva = $1', [kept.bookingId])).rows[0]!.id_categoria;
    await run.pool.query('insert into public.personal_categoria (id_personal, id_categoria) values ($1, $2)', [staff.profileId, category]);
    await run.pool.query("insert into public.horario_personal (id_personal, dia, hora_inicio, hora_fin) select $1, d, '06:00', '20:00' from generate_series(1, 7) d", [staff.profileId]);
    const manager = await bearer(keepCo.manager);
    expect((await request(app).get(api('/empresa/reservas')).set(manager)).status).toBe(200);
    expect((await request(app).post(api(`/empresa/reservas/${kept.bookingId}/asignar`)).set(manager).send({ idPersonal: staff.profileId })).status).toBe(200);

    // Una reserva creada después de la suspensión queda fuera de lo que la empresa puede operar.
    const later = await run.factory.booking('confirmada', { company: keepCo, slot: await slotAt(keepCo, 5) });
    const blocked = await request(app).post(api(`/empresa/reservas/${later.bookingId}/cancelar`)).set(manager).send({ motivo: 'No debería poder' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.codigo).toBe('company_suspended');
  }, 240_000);

  it('PR-134-002 · PB-16 · suspender o eliminar personal con reservas: 409 con la lista; solo el administrador fuerza y la reserva queda para revisión [DEC-05]', async () => {
    const admin = await bearer(await run.factory.admin('superadmin'));
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const booking = await run.factory.booking('confirmada', { company, staff, slot: await slotAt(company, 3) });

    const refused = await request(app).post(api(`/admin/cuentas/personal/${staff.profileId}/suspender`)).set(admin);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ codigo: 'staff_has_assignments' });
    expect(refused.body.error.detalles.reservas).toHaveLength(1);
    expect((await request(app).delete(api(`/admin/cuentas/personal/${staff.profileId}`)).set(admin)).status).toBe(409);

    // El responsable de la empresa no puede forzar aunque lo pida.
    const manager = await bearer(company.manager);
    const byManager = await request(app).post(api(`/empresa/personal/${staff.profileId}/suspender`)).set(manager).send({ forzar: true });
    expect([400, 404, 409]).toContain(byManager.status);

    const forced = await request(app).post(api(`/admin/cuentas/personal/${staff.profileId}/suspender`)).set(admin).send({ forzar: true });
    expect(forced.status).toBe(200);
    expect(await state(booking)).toMatchObject({ estado_reserva: 'confirmada', requiere_revision: true, motivo_revision: 'personal_forzado' });
  }, 240_000);

  it('PR-134-003 · PB-17 · una reserva atrasada se marca una sola vez sin cambiar su estado, y la marca se limpia al avanzar; el filtro requiereRevision la encuentra [DEC-06]', async () => {
    const admin = await bearer(await run.factory.admin('operaciones'));
    const company = await run.factory.certifiedCompany();
    // Dentro de 10 horas y sin personal: ya pasó el límite de 24 horas.
    const startsAt = new Date(Date.now() + 10 * 3_600_000);
    const booking = await run.factory.booking('confirmada', { company, slot: await run.factory.slot(company, { startsAt }) });
    const result = await container.internal.worker.reviewOverdueBookings();
    expect(result).toMatchObject({ marked: expect.any(Number) });
    expect(await state(booking)).toMatchObject({ estado_reserva: 'confirmada', requiere_revision: true, motivo_revision: 'sin_personal_24h' });
    // La tarea se limita a una vez cada 10 minutos; aun así, la marca ya existe y el aviso salió una sola vez.
    await container.internal.worker.reviewOverdueBookings();
    const notices = await run.pool.query<{ n: number }>("select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'reserva_requiere_revision'", [booking.bookingId]);
    expect(notices.rows[0]!.n).toBe(1);

    const flagged = await request(app).get(api('/admin/reservas')).set(admin).query({ requiereRevision: 'true', idEmpresa: company.companyId });
    expect(flagged.body.elementos.map((b: { idReserva: string }) => b.idReserva)).toEqual([booking.bookingId]);
    expect(flagged.body.elementos[0]).toMatchObject({ requiereRevision: true, motivoRevision: 'sin_personal_24h' });
    const own = await request(app).get(api('/empresa/reservas')).set(await bearer(company.manager)).query({ requiereRevision: 'true' });
    expect(own.body.elementos.map((b: { idReserva: string }) => b.idReserva)).toEqual([booking.bookingId]);

    await run.pool.query("update public.reserva set estado_reserva = 'cancelada' where id_reserva = $1", [booking.bookingId]);
    expect(await state(booking)).toMatchObject({ requiere_revision: false, motivo_revision: null });
  }, 240_000);

  it('PR-134-004 · PB-18 · cambiar slaHoras recalcula el vencimiento de los tickets abiertos de esa prioridad [DEC-07]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const household = await run.factory.household();
    const opened = await request(app).post(api('/hogar/tickets')).set(await bearer(household)).send({ tipo: 'calidad', descripcion: 'Quedó sucio' });
    run.registry.addRow('public.ticket_soporte', opened.body.idTicket);
    const id: string = opened.body.idTicket;
    const read = async () => (await run.pool.query<{ prioridad: string; horas: number }>(
      'select prioridad::text, extract(epoch from (sla_vencimiento - fecha_creacion))::int / 3600 as horas from public.ticket_soporte where id_ticket = $1', [id])).rows[0]!;
    const before = await read();
    const target = before.horas === 7 ? 9 : 7;
    const changed = await request(app).patch(api('/admin/configuracion')).set(superadmin).send({ slaHoras: { [before.prioridad]: target } });
    expect(changed.status).toBe(200);
    expect((await read()).horas).toBe(target);
    await request(app).patch(api('/admin/configuracion')).set(superadmin).send({ slaHoras: { [before.prioridad]: before.horas } });
  }, 120_000);
});
