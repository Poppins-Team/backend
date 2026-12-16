import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount, TestCompany, TestHousehold, TestSlot, TestStaff } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G6 contra la base local: reservas desde el administrador (PB-42 a PB-44). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que crearon la API y el pago y que el registro no conoce: intentos, pagos y eventos de las reservas y los tickets.
  const bookingIds = run.registry.rows('public.reserva');
  const aggregates = [...bookingIds, ...run.registry.rows('public.ticket_soporte')];
  const ids = async (sql: string, list: readonly string[]) => (await run.pool.query<{ id: string }>(sql, [list])).rows.map((r) => r.id);
  for (const id of await ids('select id from interno.intento_pago where id_reserva = any($1::uuid[])', bookingIds)) run.registry.addRow('interno.intento_pago', id);
  for (const id of await ids('select id_pago as id from public.pago where id_reserva = any($1::uuid[])', bookingIds)) run.registry.addRow('public.pago', id);
  for (const id of await ids('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', bookingIds)) run.registry.addRow('public.seguimiento', id);
  for (const id of await ids('select id from interno.outbox where id_agregado = any($1::uuid[])', aggregates)) run.registry.addRow('interno.outbox', id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });

/** Un día futuro a las 14:00 UTC (10:00 en Santo Domingo): la franja de 2 horas cae en el mismo día local. */
function at(daysAhead: number): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysAhead, 14, 0, 0));
}

interface Offer { company: TestCompany; category: string; slot: TestSlot }
async function offer(): Promise<Offer> {
  const company = await run.factory.certifiedCompany();
  const category = await run.factory.category();
  await run.factory.offerService(company, category, 200_000);
  return { company, category, slot: await run.factory.slot(company, { capacity: 3, startsAt: at(5) }) };
}

/** Un método guardado por el propio hogar, con el simulador de la pasarela. */
async function savedMethod(household: TestHousehold): Promise<string> {
  const { token } = (await request(app).get(api('/pasarela-simulada/tokenizar')).query({ ultimos: '4242' })).body as { token: string };
  const saved = await request(app).post(api('/hogar/metodos-pago')).set(await bearer(household)).send({ tipo: 'tarjeta_credito', token, ultimosDigitos: '4242', marca: 'visa', vencimiento: '12/29' });
  expect(saved.status).toBe(201);
  run.registry.addRow('public.metodo_pago', saved.body.idMetodoPago);
  return saved.body.idMetodoPago as string;
}

async function householdTicket(household: TestHousehold, bookingId?: string): Promise<string> {
  const res = await request(app).post(api('/hogar/tickets')).set(await bearer(household))
    .send({ tipo: 'otro', descripcion: 'Solicitud por teléfono', ...(bookingId ? { idReserva: bookingId } : {}) });
  expect(res.status).toBe(201);
  run.registry.addRow('public.ticket_soporte', res.body.idTicket);
  return res.body.idTicket as string;
}

async function companyTicket(company: TestCompany): Promise<string> {
  const res = await request(app).post(api('/empresa/tickets')).set(await bearer(company.manager)).send({ tipo: 'otro', descripcion: 'Piden cambiar la fecha' });
  expect(res.status).toBe(201);
  run.registry.addRow('public.ticket_soporte', res.body.idTicket);
  return res.body.idTicket as string;
}

/** Personal con horario de lunes a domingo, de 07:00 a 20:00 (hora local). */
async function staffWithSchedule(company: TestCompany): Promise<TestStaff> {
  const staff = await run.factory.verifiedStaff(company);
  for (let day = 1; day <= 7; day++) {
    await run.pool.query("insert into public.horario_personal (id_personal, dia, hora_inicio, hora_fin) values ($1, $2, '07:00', '20:00')", [staff.profileId, day]);
  }
  return staff;
}

interface BookingRow {
  estado_reserva: string; id_cupo: string; fecha_hora: Date; precio_total: string; id_personal: string | null; id_responsable: string | null;
  requiere_revision: boolean; hora_fin_real: Date | null; notas: string | null; creado_por_administrador: string | null;
}
const booking = async (id: string) => (await run.pool.query<BookingRow>('select * from public.reserva where id_reserva = $1', [id])).rows[0]!;
const occupied = async (slotId: string) => (await run.pool.query<{ n: number }>('select cupos_ocupados as n from public.cupo where id_cupo = $1', [slotId])).rows[0]!.n;

interface AuditRow { accion: string; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null }
const auditOf = async (bookingId: string) => (await run.pool.query<AuditRow>(
  `select accion, valor_anterior, valor_nuevo, motivo from public.bitacora_auditoria
    where entidad_afectada = 'reserva' and id_entidad_afectada = $1 order by fecha_creacion`, [bookingId])).rows;
const events = async (bookingId: string, type: string) => (await run.pool.query<{ payload: Record<string, unknown> }>(
  'select payload from interno.outbox where id_agregado = $1 and tipo_evento = $2', [bookingId, type])).rows;

async function flag(bookingId: string): Promise<void> {
  await run.pool.query("update public.reserva set requiere_revision = true, motivo_revision = 'excede_duracion', fecha_revision = now() where id_reserva = $1", [bookingId]);
}

describe('BACKEND-3 · G6 reservas', () => {
  it('PR-146-001 · PB-42 · reserva creada por el administrador: exige el ticket del hogar y un método guardado; cobra igual que el hogar, con creado_por_administrador y bitácora [D-2, BACKEND-3 G6]', async () => {
    const adminAccount = await run.factory.admin('operaciones');
    const operations = await bearer(adminAccount);
    const o = await offer();
    const household = await run.factory.household();
    const methodId = await savedMethod(household);
    const ticketId = await householdTicket(household);
    const other = await run.factory.household();
    const otherMethod = await savedMethod(other);
    const otherTicket = await householdTicket(other);
    const withoutMethod = await run.factory.household();
    const withoutMethodTicket = await householdTicket(withoutMethod);

    const body = (extra: Record<string, unknown> = {}) => ({
      idUsuario: household.profileId, idDireccion: household.addressId, idCupo: o.slot.slotId, idCategoria: o.category,
      idMetodoPago: methodId, idTicket: ticketId, motivo: 'El cliente pidió la reserva por teléfono', ...extra,
    });
    const post = (payload: object, key: string | null = randomUUID()) => {
      const req = request(app).post(api('/admin/reservas')).set(operations);
      if (key) req.set('Idempotency-Key', key);
      return req.send(payload);
    };

    // Sin ticket, sin clave o sin motivo: 400. Ticket de otro hogar: 409. Método ajeno: 404. Hogar sin métodos: 409.
    const { idTicket: _omit, ...noTicket } = body();
    expect((await post(noTicket)).status).toBe(400);
    expect((await post(body(), null)).body.error.codigo).toBe('idempotency_key_required');
    const { motivo: _m, ...noReason } = body();
    expect((await post(noReason)).status).toBe(400);
    const foreignTicket = await post(body({ idTicket: otherTicket }));
    expect(foreignTicket.status).toBe(409);
    expect(foreignTicket.body.error.codigo).toBe('ticket_not_related');
    const foreignMethod = await post(body({ idMetodoPago: otherMethod }));
    expect(foreignMethod.status).toBe(404);
    expect(foreignMethod.body.error.codigo).toBe('payment_method_not_found');
    const noMethod = await post(body({ idUsuario: withoutMethod.profileId, idDireccion: withoutMethod.addressId, idTicket: withoutMethodTicket }));
    expect(noMethod.status).toBe(409);
    expect(noMethod.body.error.codigo).toBe('no_saved_payment_method');
    expect((await request(app).post(api('/admin/reservas')).set(await bearer(await run.factory.admin('soporte'))).set('Idempotency-Key', randomUUID()).send(body())).status).toBe(403);
    expect(await occupied(o.slot.slotId)).toBe(0);

    // Creada: agendada con la retención, el cupo ocupado y la sesión de cobro con el método guardado.
    const key = randomUUID();
    const created = await post(body(), key);
    expect(created.status).toBe(201);
    run.registry.addRow('public.reserva', created.body.idReserva);
    expect(created.body).toMatchObject({ estado: 'agendada', idHogar: household.profileId, idEmpresa: o.company.companyId });
    expect(created.body.sesionPago.urlPago).toMatch(new RegExp(`/pasarela-simulada/pagar/${created.body.sesionPago.referencia}$`));
    expect(await occupied(o.slot.slotId)).toBe(1);
    const row = await booking(created.body.idReserva);
    expect(row.creado_por_administrador).toBe(adminAccount.profileId);
    const audit = await auditOf(created.body.idReserva);
    expect(audit).toEqual([expect.objectContaining({ accion: 'crear_reserva', motivo: 'El cliente pidió la reserva por teléfono' })]);
    expect(JSON.parse(audit[0]!.valor_nuevo!)).toMatchObject({ idUsuario: household.profileId, idTicket: ticketId, totalCentavos: created.body.totalCentavos });

    // El reenvío con la misma clave: la misma reserva y la misma sesión, un solo intento y un solo lugar del cupo.
    const again = await post(body(), key);
    expect(again.status).toBe(201);
    expect(again.body.idReserva).toBe(created.body.idReserva);
    expect(again.body.sesionPago.referencia).toBe(created.body.sesionPago.referencia);
    expect((await run.pool.query('select 1 from interno.intento_pago where id_reserva = $1', [created.body.idReserva])).rowCount).toBe(1);
    expect(await occupied(o.slot.slotId)).toBe(1);
    const method = await run.pool.query<{ id_metodo_pago: string }>('select id_metodo_pago from public.pago where id_reserva = $1', [created.body.idReserva]);
    expect(method.rows[0]!.id_metodo_pago).toBe(methodId);

    // La pasarela aprueba: la reserva se confirma y el pago es por el total, como la del hogar.
    const paid = await request(app).get(api(`/pasarela-simulada/pagar/${created.body.sesionPago.referencia}`)).query({ resultado: 'aprobado' });
    expect(paid.body).toMatchObject({ resultado: 'confirmada' });
    const detail = await request(app).get(api(`/admin/reservas/${created.body.idReserva}`)).set(operations);
    expect(detail.body.estado).toBe('confirmada');
    expect(detail.body.pago).toMatchObject({ estado: 'aprobado', montoCobradoCentavos: created.body.totalCentavos });

    // El hogar agenda lo mismo por su ruta: el mismo precio congelado.
    const own = await request(app).post(api('/hogar/reservas')).set(await bearer(household)).set('Idempotency-Key', randomUUID())
      .send({ idEmpresa: o.company.companyId, idCategoria: o.category, idCupo: o.slot.slotId, idDireccion: household.addressId });
    expect(own.status).toBe(201);
    run.registry.addRow('public.reserva', own.body.idReserva);
    const { precioCategoriaCentavos, subtotalCentavos, itbisCentavos, totalCentavos } = own.body.desglose;
    expect(created.body.desglose).toMatchObject({ precioCategoriaCentavos, subtotalCentavos, itbisCentavos, totalCentavos });
    expect(precioCategoriaCentavos).toBe(200_000);
  }, 240_000);

  it('PR-146-002 · PB-43 · reprogramar: sin ticket 400, ticket ajeno 409; con ticket y cupo libre 200, avisos y el mismo precio; personal sin disponibilidad → sin asignación para que la empresa asigne [D-3, DEC-13]', async () => {
    const adminAccount = await run.factory.admin('operaciones');
    const operations = await bearer(adminAccount);
    const company = await run.factory.certifiedCompany();
    const household = await run.factory.household();
    const fits = await staffWithSchedule(company);
    const slot1 = await run.factory.slot(company, { capacity: 2, startsAt: at(5) });
    const slot2 = await run.factory.slot(company, { capacity: 2, startsAt: at(6) });
    const full = await run.factory.slot(company, { capacity: 1, startsAt: at(7) });
    await run.factory.booking('confirmada', { company, slot: full });
    const b = await run.factory.booking('confirmada', { household, company, staff: fits, slot: slot1 });
    run.registry.addRow('public.reserva', b.bookingId);
    const before = await booking(b.bookingId);
    const ticket = await householdTicket(household, b.bookingId);
    const stranger = await run.factory.household();
    const strangerTicket = await householdTicket(stranger);
    const otherCompanyTicket = await companyTicket(await run.factory.certifiedCompany());
    const path = api(`/admin/reservas/${b.bookingId}/reprogramar`);

    expect((await request(app).post(path).set(operations).send({ idCupo: slot2.slotId, motivo: 'El cliente pidió otro día' })).status).toBe(400);
    for (const foreign of [strangerTicket, otherCompanyTicket]) {
      const res = await request(app).post(path).set(operations).send({ idCupo: slot2.slotId, idTicket: foreign, motivo: 'El cliente pidió otro día' });
      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('ticket_not_related');
    }
    expect((await request(app).post(path).set(operations).send({ idCupo: full.slotId, idTicket: ticket, motivo: 'El cliente pidió otro día' })).body.error.codigo).toBe('slot_unavailable');
    expect((await request(app).post(path).set(await bearer(await run.factory.admin('finanzas'))).send({ idCupo: slot2.slotId, idTicket: ticket, motivo: 'El cliente pidió otro día' })).status).toBe(403);

    // Con el ticket del hogar y cupo libre: 200, cupo y hora nuevos, el mismo precio; el personal puede y se queda.
    const moved = await request(app).post(path).set(operations).send({ idCupo: slot2.slotId, idTicket: ticket, motivo: 'El cliente pidió otro día' });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ estado: 'confirmada', personalRetirado: false, fechaHora: slot2.startsAt.toISOString() });
    expect(moved.body.personal.idPersonal).toBe(fits.profileId);
    const after = await booking(b.bookingId);
    expect(after.id_cupo).toBe(slot2.slotId);
    expect(after.precio_total).toBe(before.precio_total);
    expect([await occupied(slot1.slotId), await occupied(slot2.slotId)]).toEqual([0, 1]);
    const audit = await auditOf(b.bookingId);
    expect(audit.map((a) => [a.accion, a.motivo])).toEqual([['reprogramar_reserva', 'El cliente pidió otro día']]);
    expect(JSON.parse(audit[0]!.valor_anterior!)).toMatchObject({ idCupo: slot1.slotId });
    expect(JSON.parse(audit[0]!.valor_nuevo!)).toMatchObject({ idCupo: slot2.slotId, idPersonal: fits.profileId });

    // Avisos al hogar, a la empresa y al personal.
    const [event] = await events(b.bookingId, 'reserva_reprogramada');
    expect(event).toBeDefined();
    await container.internal.notify({ eventType: 'reserva_reprogramada', aggregate: 'reserva', aggregateId: b.bookingId, payload: event!.payload });
    const notices = await run.pool.query<{ id_usuario: string | null; id_responsable: string | null; id_personal: string | null; tipo: string }>(
      'select id_usuario, id_responsable, id_personal, tipo_evento::text as tipo from public.notificacion where mensaje like $1', [`%${b.code}%cambió de fecha%`]);
    expect(notices.rows.map((n) => n.id_usuario ?? n.id_responsable ?? n.id_personal).sort())
      .toEqual([household.profileId, company.manager.profileId, fits.profileId].sort());
    // G8 (M-023): el aviso se guarda con su propio tipo.
    expect(new Set(notices.rows.map((n) => n.tipo))).toEqual(new Set(['reserva_reprogramada']));

    // Con el ticket de la empresa y un personal que no puede en el horario nuevo (sin horario): queda confirmada y sin personal.
    const cannot = await run.factory.verifiedStaff(company);
    const slot3 = await run.factory.slot(company, { capacity: 2, startsAt: at(8) });
    const slot4 = await run.factory.slot(company, { capacity: 2, startsAt: at(9) });
    const b2 = await run.factory.booking('confirmada', { company, staff: cannot, slot: slot3 });
    run.registry.addRow('public.reserva', b2.bookingId);
    const unassigned = await request(app).post(api(`/admin/reservas/${b2.bookingId}/reprogramar`)).set(operations)
      .send({ idCupo: slot4.slotId, idTicket: await companyTicket(company), motivo: 'La empresa pidió mover la reserva' });
    expect(unassigned.status).toBe(200);
    expect(unassigned.body).toMatchObject({ estado: 'confirmada', personalRetirado: true, personal: null });
    expect((await booking(b2.bookingId)).id_personal).toBeNull();
    const [moveEvent] = await events(b2.bookingId, 'reserva_reprogramada');
    expect(moveEvent!.payload).toMatchObject({ idPersonalAnterior: cannot.profileId });

    // En camino ya no se reprograma.
    const onTheWay = await run.factory.booking('en_camino', { household, company, slot: await run.factory.slot(company, { startsAt: at(10) }) });
    const late = await request(app).post(api(`/admin/reservas/${onTheWay.bookingId}/reprogramar`)).set(operations)
      .send({ idCupo: slot4.slotId, idTicket: ticket, motivo: 'El cliente pidió otro día' });
    expect(late.status).toBe(409);
    expect(late.body.error.codigo).toBe('reschedule_not_allowed');
  }, 240_000);

  it('PR-146-003 · PB-44 · resolver la revisión: completar con la hora de fin y cancelar con reembolso parcial; la marca se quita; sin marca 409 [TRANS-005, TRANS-006]', async () => {
    const operations = await bearer(await run.factory.admin('operaciones'));
    const company = await run.factory.certifiedCompany();

    const running = await run.factory.booking('en_ejecucion', { company, slot: await run.factory.slot(company, { startsAt: new Date(Date.now() - 5 * 3_600_000) }) });
    const path = api(`/admin/reservas/${running.bookingId}/resolver-revision`);
    const notFlagged = await request(app).post(path).set(operations).send({ accion: 'completar', horaFinReal: new Date().toISOString(), motivo: 'El personal terminó' });
    expect(notFlagged.status).toBe(409);
    expect(notFlagged.body.error.codigo).toBe('booking_not_in_review');
    await flag(running.bookingId);
    expect((await request(app).post(path).set(operations).send({ accion: 'completar', motivo: 'El personal terminó' })).status).toBe(400);
    const future = await request(app).post(path).set(operations).send({ accion: 'completar', horaFinReal: new Date(Date.now() + 3_600_000).toISOString(), motivo: 'El personal terminó' });
    expect(future.body.error.codigo).toBe('invalid_end_time');
    const endedAt = new Date(Date.now() - 60_000);
    const completed = await request(app).post(path).set(operations).send({ accion: 'completar', horaFinReal: endedAt.toISOString(), motivo: 'El personal confirmó por teléfono que terminó' });
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({ estado: 'completada', requiereRevision: false, motivoRevision: null, reembolsoCentavos: 0 });
    const done = await booking(running.bookingId);
    expect(done.requiere_revision).toBe(false);
    expect(done.hora_fin_real?.getTime()).toBe(endedAt.getTime());
    expect((await events(running.bookingId, 'servicio_completado')).length).toBe(1);

    const confirmed = await run.factory.booking('confirmada', { company, slot: await run.factory.slot(company, { startsAt: at(5) }) });
    await flag(confirmed.bookingId);
    const cancelPath = api(`/admin/reservas/${confirmed.bookingId}/resolver-revision`);
    const tooMuch = await request(app).post(cancelPath).set(operations).send({ accion: 'cancelar', montoReembolsoCentavos: 150_001, motivo: 'La empresa no llegó' });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error.codigo).toBe('invalid_refund_amount');
    const cancelled = await request(app).post(cancelPath).set(operations).send({ accion: 'cancelar', montoReembolsoCentavos: 50_000, motivo: 'Se hizo media limpieza' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ estado: 'cancelada', requiereRevision: false, reembolsoCentavos: 50_000 });
    expect(cancelled.body.pago).toMatchObject({ estado: 'aprobado', montoReembolsadoCentavos: 50_000 });
    expect((await booking(confirmed.bookingId)).requiere_revision).toBe(false);
    expect((await events(confirmed.bookingId, 'reembolso_requerido'))[0]!.payload).toMatchObject({ montoCentavos: 50_000 });
    expect((await auditOf(confirmed.bookingId)).map((a) => [a.accion, a.motivo])).toEqual([['resolver_revision_reserva', 'Se hizo media limpieza']]);
    expect((await request(app).post(cancelPath).set(operations).send({ accion: 'cancelar', montoReembolsoCentavos: 0, motivo: 'Otra vez' })).body.error.codigo).toBe('booking_not_in_review');
  }, 240_000);

  it('PR-146-004 · G6 · asignar y reasignar con las validaciones de la empresa, personal sugerido, editar instrucciones y cancelar con motivo [§3.1, §3.4]', async () => {
    const adminAccount = await run.factory.admin('operaciones');
    const operations = await bearer(adminAccount);
    const company = await run.factory.certifiedCompany();
    const first = await staffWithSchedule(company);
    const second = await staffWithSchedule(company);
    const foreign = await run.factory.verifiedStaff(await run.factory.certifiedCompany());
    const b = await run.factory.booking('confirmada', { company, slot: await run.factory.slot(company, { startsAt: at(5) }) });
    const category = (await run.pool.query<{ id_categoria: string }>('select id_categoria from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!.id_categoria;
    for (const s of [first, second]) await run.pool.query('insert into public.personal_categoria (id_personal, id_categoria) values ($1, $2)', [s.profileId, category]);
    const base = api(`/admin/reservas/${b.bookingId}`);

    const suggested = await request(app).get(`${base}/personal-sugerido`).set(await bearer(await run.factory.admin('soporte')));
    expect(suggested.status).toBe(200);
    expect(suggested.body.elementos.map((e: { idPersonal: string }) => e.idPersonal).sort()).toEqual([first.profileId, second.profileId].sort());

    const other = await request(app).post(`${base}/asignar`).set(operations).send({ idPersonal: foreign.profileId, motivo: 'La empresa pidió ayuda' });
    expect(other.status).toBe(409);
    expect(other.body.error.codigo).toBe('staff_of_other_company');
    const assigned = await request(app).post(`${base}/asignar`).set(operations).send({ idPersonal: first.profileId, motivo: 'La empresa pidió ayuda' });
    expect(assigned.status).toBe(200);
    expect(assigned.body.personal.idPersonal).toBe(first.profileId);
    expect((await booking(b.bookingId)).id_responsable).toBeNull();
    const twice = await request(app).post(`${base}/asignar`).set(operations).send({ idPersonal: second.profileId, motivo: 'La empresa pidió ayuda' });
    expect(twice.body.error.codigo).toBe('booking_already_assigned');
    const reassigned = await request(app).post(`${base}/reasignar`).set(operations).send({ idPersonal: second.profileId, motivo: 'El personal se enfermó' });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.personal.idPersonal).toBe(second.profileId);

    const edited = await request(app).patch(base).set(operations).send({ instrucciones: 'Tocar el timbre del 3B', motivo: 'El cliente llamó con la indicación' });
    expect(edited.status).toBe(200);
    expect(edited.body.notas).toBe('Tocar el timbre del 3B');
    expect((await request(app).patch(base).set(operations).send({ instrucciones: 'x', precioTotal: 1, motivo: 'Cambiar el precio' })).status).toBe(400);

    const shortReason = await request(app).post(`${base}/cancelar`).set(operations).send({ motivo: 'No' });
    expect(shortReason.status).toBe(400);
    const cancelled = await request(app).post(`${base}/cancelar`).set(operations).send({ motivo: 'La empresa no se presentó' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ estado: 'cancelada', reembolsoCentavos: 150_000 });
    expect((await request(app).patch(base).set(operations).send({ instrucciones: null, motivo: 'Ya no aplica' })).body.error.codigo).toBe('booking_closed');

    const audit = await auditOf(b.bookingId);
    expect(audit.map((a) => [a.accion, a.motivo])).toEqual([
      ['asignar_personal', 'La empresa pidió ayuda'],
      ['reasignar_personal', 'El personal se enfermó'],
      ['editar_reserva', 'El cliente llamó con la indicación'],
      ['cancelar_reserva', 'La empresa no se presentó'],
    ]);
    expect(JSON.parse(audit[1]!.valor_anterior!)).toEqual({ idPersonal: first.profileId });
    expect(JSON.parse(audit[2]!.valor_nuevo!)).toEqual({ instrucciones: 'Tocar el timbre del 3B' });
  }, 240_000);
});
