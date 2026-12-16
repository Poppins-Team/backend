import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestBooking, TestCompany, TestSlot, TestStaff } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Reservas de la empresa: asignar, reasignar y cancelar de punta a punta (CP4.4, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Hitos y eventos que crearon las operaciones (las categorías y horarios del personal se borran en cascada).
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.seguimiento', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (c: TestCompany) => ({ Authorization: `Bearer ${(await run.factory.session(c.manager)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;

/** Un cupo a las 14:00 UTC (10:00 en Santo Domingo) dentro de `days` días: cae dentro del horario de prueba. */
async function slotAt(company: TestCompany, days: number): Promise<TestSlot> {
  const startsAt = new Date(Date.now() + days * 86_400_000);
  startsAt.setUTCHours(14, 0, 0, 0);
  return run.factory.slot(company, { startsAt });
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

const row = async (b: TestBooking) => (await run.pool.query<{
  estado_reserva: string; id_personal: string | null; id_responsable: string | null; fecha_asignacion: Date | null; fecha_confirmacion_recepcion: Date | null;
}>('select estado_reserva, id_personal, id_responsable, fecha_asignacion, fecha_confirmacion_recepcion from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!;
const milestones = async (b: TestBooking) => (await run.pool.query<{ id_personal: string; evento_seguimiento: string }>(
  'select id_personal, evento_seguimiento from public.seguimiento where id_reserva = $1 order by fecha_evento, id_seguimiento', [b.bookingId])).rows;
const outbox = async (b: TestBooking, type: string) => (await run.pool.query<{ n: number }>(
  'select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = $2', [b.bookingId, type])).rows[0]!.n;

describe('reservas de la empresa contra Supabase real', () => {
  it('PR-44-010 · otra empresa recibe 404 en el detalle; las confirmadas traen dirección completa, desglose, comisión y neto (las agendadas, solo para consulta, BE-008) [RS-18, RS-07, S3, S13]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const h = await auth(company);
    const scheduled = await run.factory.booking('agendada', { company });
    const confirmed = await run.factory.booking('confirmada', { company, priceCents: 200_000 });
    await run.pool.query('update public.pago set comision_poppins = 300.00, monto_neto = 1700.00 where id_reserva = $1', [confirmed.bookingId]);

    const list = await request(app).get(api('/empresa/reservas')).set(h);
    expect(list.status).toBe(200);
    expect(idsOf(list)).toEqual([scheduled.bookingId, confirmed.bookingId].sort());
    expect((await request(app).get(api(`/empresa/reservas/${scheduled.bookingId}`)).set(await auth(other))).status).toBe(404);
    expect((await request(app).get(api(`/empresa/reservas/${confirmed.bookingId}`)).set(await auth(other))).status).toBe(404);

    const detail = await request(app).get(api(`/empresa/reservas/${confirmed.bookingId}`)).set(h);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      estado: 'confirmada', direccion: { calle: expect.any(String), ciudad: expect.any(String) },
      desglose: { totalCentavos: 200_000 }, pago: { estado: 'aprobado', montoCobradoCentavos: 200_000, comisionCentavos: 30_000, netoCentavos: 170_000 },
    });
  }, 120_000);

  it('PR-44-011 · el personal sugerido es el verificado, disponible, con la categoría, horario compatible y sin otra reserva que se solape [CP4.4]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const slot = await slotAt(company, 5);
    const booking = await run.factory.booking('confirmada', { company, slot });
    const good = await qualifiedStaff(company, booking);
    const busy = await qualifiedStaff(company, booking);
    await run.factory.booking('confirmada', { company, slot, staff: busy }); // misma franja: ocupado
    const onVacation = await qualifiedStaff(company, booking);
    await run.pool.query("update public.personal set estado_disponibilidad = 'vacaciones' where id_personal = $1", [onVacation.profileId]);
    const pending = await qualifiedStaff(company, booking);
    await run.pool.query("update public.personal set estado_verificacion = 'pendiente' where id_personal = $1", [pending.profileId]);
    await run.factory.verifiedStaff(company); // sin categoría ni horario

    const detail = await request(app).get(api(`/empresa/reservas/${booking.bookingId}`)).set(h);
    expect(detail.body.personalSugerido.map((s: { idPersonal: string }) => s.idPersonal)).toEqual([good.profileId]);
  }, 120_000);

  it('PR-44-012 · asignar: queda con id_responsable y fecha_asignacion, hito asignado y outbox; otra vez → 409 (eso es reasignar); personal no verificado, de otra empresa u ocupado → 409 [RN-04, S9, CP4.4]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const h = await auth(company);
    const slot = await slotAt(company, 6);
    const booking = await run.factory.booking('confirmada', { company, slot });
    const staff = await qualifiedStaff(company, booking);

    const pending = await qualifiedStaff(company, booking);
    await run.pool.query("update public.personal set estado_verificacion = 'pendiente' where id_personal = $1", [pending.profileId]);
    const unverified = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: pending.profileId });
    expect(unverified.status).toBe(409);
    expect(unverified.body.error.codigo).toBe('staff_not_verified');
    const foreign = await run.factory.verifiedStaff(other);
    expect((await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: foreign.profileId })).body.error.codigo).toBe('staff_of_other_company');
    const busy = await qualifiedStaff(company, booking);
    await run.factory.booking('confirmada', { company, slot, staff: busy });
    expect((await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: busy.profileId })).body.error.codigo).toBe('staff_busy');

    const assigned = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: staff.profileId });
    expect(assigned.status).toBe(200);
    expect(assigned.body.personal.idPersonal).toBe(staff.profileId);
    const saved = await row(booking);
    expect(saved).toMatchObject({ id_personal: staff.profileId, id_responsable: company.manager.profileId });
    expect(saved.fecha_asignacion).not.toBeNull();
    expect(await milestones(booking)).toEqual([{ id_personal: staff.profileId, evento_seguimiento: 'asignado' }]);
    expect(await outbox(booking, 'personal_asignado')).toBe(1);

    const again = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: staff.profileId });
    expect(again.status).toBe(409);
    expect(again.body.error.codigo).toBe('booking_already_assigned');
  }, 120_000);

  it('PR-134-005 · PB-14 · reasignar (DEC-03): confirmada sin recepción confirmada → 200 y aviso a las dos trabajadoras; con la recepción confirmada también, y la confirmación anterior se borra; desde en_camino → 409 [DEC-03, S9]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const slot = await slotAt(company, 7);
    const booking = await run.factory.booking('confirmada', { company, slot });
    const first = await qualifiedStaff(company, booking);
    const second = await qualifiedStaff(company, booking);
    await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: first.profileId });

    // Sin que la primera trabajadora haya confirmado la recepción: reasigna igual.
    const early = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/reasignar`)).set(h).send({ idPersonal: second.profileId, motivo: 'Se enfermó' });
    expect(early.status).toBe(200);
    expect(await row(booking)).toMatchObject({ id_personal: second.profileId, fecha_confirmacion_recepcion: null });
    const event = (await run.pool.query<{ payload: { idPersonalAnterior?: string; reasignacion?: boolean } }>(
      "select payload from interno.outbox where id_agregado = $1 and tipo_evento = 'personal_asignado' order by fecha_creacion desc limit 1", [booking.bookingId])).rows[0];
    expect(event?.payload).toMatchObject({ idPersonalAnterior: first.profileId, reasignacion: true });

    // Con la recepción ya confirmada, también; la confirmación se borra y el hito es el del nuevo personal.
    await run.pool.query('update public.reserva set fecha_confirmacion_recepcion = now() where id_reserva = $1', [booking.bookingId]);
    const moved = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/reasignar`)).set(h).send({ idPersonal: first.profileId, motivo: 'Cambio de ruta' });
    expect(moved.status).toBe(200);
    expect(await row(booking)).toMatchObject({ id_personal: first.profileId, fecha_confirmacion_recepcion: null, id_responsable: company.manager.profileId });
    expect((await milestones(booking)).map((m) => m.id_personal)).toEqual([first.profileId, second.profileId, first.profileId]);

    await run.pool.query("update public.reserva set estado_reserva = 'en_camino', fecha_confirmacion_recepcion = now() where id_reserva = $1", [booking.bookingId]);
    const late = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/reasignar`)).set(h).send({ idPersonal: second.profileId, motivo: 'Otro cambio' });
    expect(late.status).toBe(409);
    expect(late.body.error.codigo).toBe('reassignment_not_allowed');
  }, 120_000);

  it('PR-44-014 · cancelar: desde en_camino → 409; desde confirmada libera el cupo, reembolsa el 100 % (pago reembolsado) y encola reserva_cancelada y reembolso_requerido [§7.4, D-28, S14]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const onTheWay = await run.factory.booking('en_camino', { company });
    const refused = await request(app).post(api(`/empresa/reservas/${onTheWay.bookingId}/cancelar`)).set(h).send({ motivo: 'Sin personal' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.codigo).toBe('cancellation_not_allowed');

    const booking = await run.factory.booking('confirmada', { company, priceCents: 180_000 });
    const occupied = async () => (await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [booking.slotId])).rows[0]!.cupos_ocupados;
    expect(await occupied()).toBe(1);
    const res = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/cancelar`)).set(h).send({ motivo: 'No hay personal disponible' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'cancelada', motivoCancelacion: 'No hay personal disponible', direccion: { calle: null } });
    expect(await row(booking)).toMatchObject({ estado_reserva: 'cancelada', id_responsable: company.manager.profileId });
    expect(await occupied()).toBe(0);
    const payment = (await run.pool.query<{ estado: string; monto_reembolsado: string; monto_cobrado: string }>(
      'select estado, monto_reembolsado, monto_cobrado from public.pago where id_reserva = $1', [booking.bookingId])).rows[0]!;
    expect(payment).toMatchObject({ estado: 'reembolsado', monto_reembolsado: payment.monto_cobrado });
    expect(await outbox(booking, 'reserva_cancelada')).toBe(1);
    expect(await outbox(booking, 'reembolso_requerido')).toBe(1);
    // La cancelada sigue visible para la empresa (tuvo pago), sin dirección completa.
    expect((await request(app).get(api('/empresa/reservas')).set(h).query({ estado: 'cancelada' })).body.total).toBe(1);
  }, 120_000);

  /** Reservas de una empresa nueva: dos sin personal y dos con personal asignado (confirmada no trae personal; la fábrica lo recibe aparte). */
  async function mixedBookings() {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const unassigned = [await run.factory.booking('confirmada', { company }), await run.factory.booking('confirmada', { company })];
    const assigned = [
      await run.factory.booking('confirmada', { company, staff: await run.factory.verifiedStaff(company) }),
      await run.factory.booking('confirmada', { company, staff: await run.factory.verifiedStaff(company) }),
    ];
    return { company, h, unassigned: unassigned.map((b) => b.bookingId), assigned: assigned.map((b) => b.bookingId) };
  }
  const idsOf = (res: { body: { elementos: Array<{ idReserva: string }> } }) => res.body.elementos.map((b) => b.idReserva).sort();

  it('PR-122-006 · sinPersonal=true devuelve solo las reservas sin personal y su total coincide [BE-007]', async () => {
    const { h, unassigned } = await mixedBookings();
    const list = await request(app).get(api('/empresa/reservas')).set(h).query({ sinPersonal: 'true' });
    expect(list.status).toBe(200);
    expect(idsOf(list)).toEqual([...unassigned].sort());
    expect(list.body.total).toBe(2);
  }, 120_000);

  it('PR-122-007 · sinPersonal=false devuelve solo las asignadas y su total coincide [BE-007]', async () => {
    const { h, assigned } = await mixedBookings();
    const list = await request(app).get(api('/empresa/reservas')).set(h).query({ sinPersonal: 'false' });
    expect(list.status).toBe(200);
    expect(idsOf(list)).toEqual([...assigned].sort());
    expect(list.body.total).toBe(2);
  }, 120_000);

  it('PR-122-008 · sin el parámetro sinPersonal devuelve todas las visibles [BE-007]', async () => {
    const { h, unassigned, assigned } = await mixedBookings();
    const list = await request(app).get(api('/empresa/reservas')).set(h);
    expect(list.status).toBe(200);
    expect(idsOf(list)).toEqual([...unassigned, ...assigned].sort());
    expect(list.body.total).toBe(4);
  }, 120_000);

  it('PR-122-009 · sinPersonal combinado con idCategoria respeta ambos filtros [BE-007]', async () => {
    const { h, unassigned, assigned } = await mixedBookings();
    // Todas las reservas de la fábrica usan la misma categoría; la lista con esa categoría y sinPersonal sigue el filtro.
    const categoryId = (await run.pool.query<{ id_categoria: string }>('select id_categoria from public.reserva where id_reserva = $1', [unassigned[0]])).rows[0]!.id_categoria;
    const same = await request(app).get(api('/empresa/reservas')).set(h).query({ sinPersonal: 'true', idCategoria: categoryId });
    expect(idsOf(same)).toEqual([...unassigned].sort());
    expect(same.body.total).toBe(2);
    const sameAssigned = await request(app).get(api('/empresa/reservas')).set(h).query({ sinPersonal: 'false', idCategoria: categoryId });
    expect(idsOf(sameAssigned)).toEqual([...assigned].sort());
    // Otra categoría: ninguna coincide aunque haya reservas sin personal.
    const other = await request(app).get(api('/empresa/reservas')).set(h).query({ sinPersonal: 'true', idCategoria: '00000000-0000-4000-8000-000000000999' });
    expect(other.status).toBe(200);
    expect(other.body.total).toBe(0);
  }, 120_000);

  /** BE-008: una agendada, una confirmada y una cancelada sin pago (retención vencida) de la misma empresa y el mismo hogar. */
  async function scheduledScenario() {
    const company = await run.factory.certifiedCompany();
    const household = await run.factory.household();
    const scheduled = await run.factory.booking('agendada', { company, household });
    const confirmed = await run.factory.booking('confirmada', { company, household });
    const expired = await run.factory.booking('agendada', { company, household });
    // Lo mismo que hace el worker al vencer los 25 minutos (cancelUnpaid): sin pago aprobado, deja de verse.
    await run.pool.query("update public.reserva set estado_reserva = 'cancelada', motivo_cancelacion = 'retencion_vencida' where id_reserva = $1", [expired.bookingId]);
    return { company, household, h: await auth(company), scheduled, confirmed, expired };
  }

  it('PR-122-044 · la lista incluye las agendadas y estado=agendada las filtra con su total; una cancelada sin pago aprobado sigue oculta [BE-008]', async () => {
    const { h, scheduled, confirmed, expired } = await scheduledScenario();
    const all = await request(app).get(api('/empresa/reservas')).set(h);
    expect(all.status).toBe(200);
    expect(idsOf(all)).toEqual([scheduled.bookingId, confirmed.bookingId].sort());
    expect(all.body.total).toBe(2);
    expect(all.body.elementos.find((b: { idReserva: string }) => b.idReserva === scheduled.bookingId)).toMatchObject({ estado: 'agendada', personal: null });

    const onlyScheduled = await request(app).get(api('/empresa/reservas')).set(h).query({ estado: 'agendada' });
    expect(idsOf(onlyScheduled)).toEqual([scheduled.bookingId]);
    expect(onlyScheduled.body.total).toBe(1);
    expect((await request(app).get(api('/empresa/reservas')).set(h).query({ estado: 'cancelada' })).body.total).toBe(0);
    expect(idsOf(all)).not.toContain(expired.bookingId);
  }, 120_000);

  it('PR-122-045 · el detalle de una agendada trae solo el sector, sin indicaciones, sin pago y sin personal sugerido; la confirmada del mismo hogar sí trae la dirección [BE-008, RS-18]', async () => {
    const { company, h, scheduled, confirmed, expired } = await scheduledScenario();
    await run.pool.query("update public.reserva set notas = 'Portón verde, tocar dos veces' where id_reserva = any($1::uuid[])", [[scheduled.bookingId, confirmed.bookingId]]);
    await qualifiedStaff(company, scheduled); // hay personal que sugerir, pero no para una agendada

    const detail = await request(app).get(api(`/empresa/reservas/${scheduled.bookingId}`)).set(h);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      estado: 'agendada', personal: null, notas: null, pago: null, personalSugerido: [],
      direccion: { alias: null, calle: null, ciudad: null, latitud: null, longitud: null, sector: expect.any(String) },
    });
    expect(detail.body.direccion.sector).not.toBe('');
    expect(JSON.stringify(detail.body)).not.toContain('Calle de Prueba');
    expect(JSON.stringify(detail.body)).not.toContain('Portón verde');

    const full = await request(app).get(api(`/empresa/reservas/${confirmed.bookingId}`)).set(h);
    expect(full.body).toMatchObject({ estado: 'confirmada', notas: 'Portón verde, tocar dos veces', direccion: { calle: 'Calle de Prueba 1' } });
    // La agendada vencida (cancelada sin pago) sigue sin existir para la empresa.
    expect((await request(app).get(api(`/empresa/reservas/${expired.bookingId}`)).set(h)).status).toBe(404);
  }, 120_000);

  it('PR-122-046 · asignar, reasignar y cancelar una agendada responden 409 y la reserva no cambia ni encola nada [BE-008]', async () => {
    const { company, h, scheduled } = await scheduledScenario();
    const staff = await qualifiedStaff(company, scheduled);
    const assign = await request(app).post(api(`/empresa/reservas/${scheduled.bookingId}/asignar`)).set(h).send({ idPersonal: staff.profileId });
    expect([assign.status, assign.body.error.codigo]).toEqual([409, 'booking_not_assignable']);
    const reassign = await request(app).post(api(`/empresa/reservas/${scheduled.bookingId}/reasignar`)).set(h).send({ idPersonal: staff.profileId, motivo: 'Cambio de ruta' });
    expect([reassign.status, reassign.body.error.codigo]).toEqual([409, 'reassignment_not_allowed']);
    const cancel = await request(app).post(api(`/empresa/reservas/${scheduled.bookingId}/cancelar`)).set(h).send({ motivo: 'Sin personal' });
    expect([cancel.status, cancel.body.error.codigo]).toEqual([409, 'cancellation_not_allowed']);

    expect(await row(scheduled)).toMatchObject({ estado_reserva: 'agendada', id_personal: null, id_responsable: null });
    expect(await milestones(scheduled)).toEqual([]);
    for (const type of ['personal_asignado', 'reserva_cancelada', 'reembolso_requerido']) expect(await outbox(scheduled, type)).toBe(0);
  }, 120_000);

  it('PR-122-047 · aislamiento: las agendadas de otra empresa no aparecen en la lista ni en el detalle, y sus acciones responden 404 [BE-008, S3]', async () => {
    const { scheduled } = await scheduledScenario();
    const other = await run.factory.certifiedCompany();
    const o = await auth(other);
    const list = await request(app).get(api('/empresa/reservas')).set(o).query({ estado: 'agendada' });
    expect([list.status, list.body.total]).toEqual([200, 0]);
    expect((await request(app).get(api(`/empresa/reservas/${scheduled.bookingId}`)).set(o)).status).toBe(404);
    const staff = await run.factory.verifiedStaff(other);
    expect((await request(app).post(api(`/empresa/reservas/${scheduled.bookingId}/asignar`)).set(o).send({ idPersonal: staff.profileId })).status).toBe(404);
    expect((await request(app).post(api(`/empresa/reservas/${scheduled.bookingId}/cancelar`)).set(o).send({ motivo: 'No es mía' })).status).toBe(404);
  }, 120_000);

  it('PR-122-048 · la búsqueda q encuentra una agendada por su código pero no por el nombre del hogar, que se revela al confirmarse [BE-008, RS-18]', async () => {
    const { household, h, scheduled, confirmed } = await scheduledScenario();
    const lastNames = (await run.pool.query<{ apellidos: string }>('select apellidos from public.usuario where id_usuario = $1', [household.profileId])).rows[0]!.apellidos;
    const byName = await request(app).get(api('/empresa/reservas')).set(h).query({ q: lastNames });
    expect(idsOf(byName)).toEqual([confirmed.bookingId]);
    const byCode = await request(app).get(api('/empresa/reservas')).set(h).query({ q: scheduled.code });
    expect(idsOf(byCode)).toEqual([scheduled.bookingId]);
  }, 120_000);

  const staffAuth = async (st: TestStaff) => ({ Authorization: `Bearer ${(await run.factory.session(st)).accessToken}` });
  const fieldAction = (b: TestBooking, what: string) => api(`/personal/asignaciones/${b.bookingId}/${what}`);
  const savedTimes = async (b: TestBooking) => (await run.pool.query<{ fecha_creacion: Date; fecha_asignacion: Date; fecha_confirmacion_recepcion: Date; hora_llegada_real: Date; hora_inicio_real: Date; hora_fin_real: Date | null }>(
    'select fecha_creacion, fecha_asignacion, fecha_confirmacion_recepcion, hora_llegada_real, hora_inicio_real, hora_fin_real from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!;

  it('PR-124-002 · el detalle de una reserva confirmada trae fechaCreacion (la de la base) y fechaEnCamino y horaFin en null [BE-006]', async () => {
    const company = await run.factory.certifiedCompany();
    const booking = await run.factory.booking('confirmada', { company });
    const detail = await request(app).get(api(`/empresa/reservas/${booking.bookingId}`)).set(await auth(company));
    expect(detail.status).toBe(200);
    expect(detail.body.fechaCreacion).toBe((await savedTimes(booking)).fecha_creacion.toISOString());
    expect(detail.body).toMatchObject({ fechaEnCamino: null, horaFin: null });
  }, 120_000);

  it('PR-124-003 · recorrido real por el personal: los hitos del detalle salen en orden cronológico y coinciden con la base [BE-006]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const booking = await run.factory.booking('confirmada', { company });
    const staff = await qualifiedStaff(company, booking);
    expect((await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: staff.profileId })).status).toBe(200);
    const sh = await staffAuth(staff);
    for (const [what, body] of [['confirmar-recepcion', {}], ['iniciar-trayecto', { etaMinutos: 20 }], ['registrar-llegada', {}], ['iniciar-limpieza', {}]] as const) {
      expect((await request(app).post(fieldAction(booking, what)).set(sh).send(body)).status, what).toBe(200);
    }
    // Mientras está en curso: ya hay trayecto, todavía no hay fin.
    const midway = await request(app).get(api(`/empresa/reservas/${booking.bookingId}`)).set(h);
    expect(midway.body.fechaEnCamino).toEqual(expect.any(String));
    expect(midway.body.horaFin).toBeNull();
    // El cierre con fotos lo prueba la suite del personal; aquí se cierra por la base para no crear evidencias.
    await run.pool.query("update public.reserva set estado_reserva = 'completada', hora_fin_real = clock_timestamp() where id_reserva = $1", [booking.bookingId]);

    const detail = await request(app).get(api(`/empresa/reservas/${booking.bookingId}`)).set(h);
    expect(detail.status).toBe(200);
    const saved = await savedTimes(booking);
    const tracked = (await run.pool.query<{ fecha_evento: Date }>(
      "select fecha_evento from public.seguimiento where id_reserva = $1 and evento_seguimiento = 'en_camino'", [booking.bookingId])).rows;
    expect(tracked).toHaveLength(1);
    expect(detail.body).toMatchObject({
      fechaCreacion: saved.fecha_creacion.toISOString(), fechaAsignacion: saved.fecha_asignacion.toISOString(),
      fechaConfirmacionRecepcion: saved.fecha_confirmacion_recepcion.toISOString(), fechaEnCamino: tracked[0]!.fecha_evento.toISOString(),
      horaLlegada: saved.hora_llegada_real.toISOString(), horaInicio: saved.hora_inicio_real.toISOString(), horaFin: saved.hora_fin_real!.toISOString(),
    });
    const order = ['fechaCreacion', 'fechaAsignacion', 'fechaConfirmacionRecepcion', 'fechaEnCamino', 'horaLlegada', 'horaInicio', 'horaFin'].map((k) => new Date(detail.body[k]).getTime());
    expect(order).toEqual([...order].sort((a, b) => a - b));
  }, 180_000);

  it('PR-124-004 · con una reasignación y dos trayectos, fechaEnCamino es el más reciente [BE-006]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const booking = await run.factory.booking('confirmada', { company });
    const first = await qualifiedStaff(company, booking);
    const second = await qualifiedStaff(company, booking);
    expect((await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: first.profileId })).status).toBe(200);
    const firstHeaders = await staffAuth(first);
    expect((await request(app).post(fieldAction(booking, 'confirmar-recepcion')).set(firstHeaders)).status).toBe(200);
    expect((await request(app).post(fieldAction(booking, 'iniciar-trayecto')).set(firstHeaders).send({ etaMinutos: 15 })).status).toBe(200);
    // Se registra un segundo trayecto posterior (el de quien toma la reserva después de reasignarla).
    await run.pool.query(
      "insert into public.seguimiento (id_reserva, id_personal, evento_seguimiento, eta_minutos, fecha_evento) values ($1, $2, 'en_camino', 10, clock_timestamp() + interval '1 minute')",
      [booking.bookingId, second.profileId]);

    const events = (await run.pool.query<{ fecha_evento: Date }>(
      "select fecha_evento from public.seguimiento where id_reserva = $1 and evento_seguimiento = 'en_camino' order by fecha_evento", [booking.bookingId])).rows;
    expect(events).toHaveLength(2);
    const detail = await request(app).get(api(`/empresa/reservas/${booking.bookingId}`)).set(h);
    expect(detail.body.fechaEnCamino).toBe(events[1]!.fecha_evento.toISOString());
  }, 180_000);

  it('PR-124-005 · asignar, reasignar y cancelar responden con los tres campos nuevos [BE-006]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const booking = await run.factory.booking('confirmada', { company });
    const first = await qualifiedStaff(company, booking);
    const second = await qualifiedStaff(company, booking);
    const shape = { fechaCreacion: expect.any(String), fechaEnCamino: null, horaFin: null };
    const assigned = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/asignar`)).set(h).send({ idPersonal: first.profileId });
    expect(assigned.status).toBe(200);
    expect(assigned.body).toMatchObject(shape);
    const reassigned = await request(app).post(api(`/empresa/reservas/${booking.bookingId}/reasignar`)).set(h).send({ idPersonal: second.profileId, motivo: 'Cambio de turno' });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body).toMatchObject(shape);
    const other = await run.factory.booking('confirmada', { company });
    const cancelled = await request(app).post(api(`/empresa/reservas/${other.bookingId}/cancelar`)).set(h).send({ motivo: 'Sin personal disponible' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject(shape);
  }, 180_000);
});
