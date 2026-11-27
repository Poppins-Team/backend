import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../../../src/app.js';
import { crearContenedor, type Contenedor } from '../../../src/composition/container.js';
import { CifradorCampos } from '../../../src/infrastructure/db/field-cipher.js';
import { STAFF_DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/staff-verifications.pg.js';
import { EVIDENCE_PATH_CONTEXT } from '../../../src/infrastructure/repositories/bookings/staff-bookings.pg.js';
import { loggerNulo } from '../../../src/shared/log.js';
import type { TestBooking, TestCompany, TestStaff } from '../../support/factories.js';
import { exifOf, jpegWithExif, minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Operación en campo del personal de punta a punta contra Supabase real (CP5.1, "Completo cuando"). */
let run: TestRunContext;
let container: Contenedor;
let app: Express;
let cipher: CifradorCampos;

beforeAll(async () => {
  run = await startTestRun();
  container = crearContenedor(run.config);
  app = crearApp({ casos: container.casos, http: container.http, logger: loggerNulo });
  cipher = new CifradorCampos(run.config.cifradoLlave);
}, 60_000);

afterAll(async () => {
  // Lo que crearon las acciones en campo: hitos, evidencias (filas y fotos), incidencias, eventos y los documentos
  // que reenvió el personal (verificación, filas y archivos).
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.seguimiento', r.id);
  for (const r of (await run.pool.query<{ id: string; archivo_url: string }>('select id_evidencia as id, archivo_url from public.evidencia_reserva where id_reserva = any($1::uuid[])', [bookings])).rows) {
    run.registry.addRow('public.evidencia_reserva', r.id);
    run.registry.addFile('evidencias', cipher.descifrar(r.archivo_url, EVIDENCE_PATH_CONTEXT));
  }
  const incidents = (await run.pool.query<{ id: string }>('select id_incidencia as id from public.incidencia where id_reserva = any($1::uuid[])', [bookings])).rows.map((r) => r.id);
  for (const id of incidents) run.registry.addRow('public.incidencia', id);
  const staffIds = run.registry.rows('public.personal');
  for (const r of (await run.pool.query<{ id: string }>('select id_verificacion_personal as id from public.verificacion_personal where id_personal = any($1::uuid[])', [staffIds])).rows) {
    run.registry.addRow('public.verificacion_personal', r.id);
  }
  const docs = await run.pool.query<{ archivo_url: string }>(
    `select d.archivo_url from public.documento_verificacion_personal d join public.verificacion_personal v using (id_verificacion_personal)
      where v.id_personal = any($1::uuid[])`, [staffIds]);
  for (const d of docs.rows) run.registry.addFile('documentos-verificacion', cipher.descifrar(d.archivo_url, STAFF_DOCUMENT_PATH_CONTEXT));
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [[...bookings, ...incidents, ...staffIds]])).rows) {
    run.registry.addRow('interno.outbox', r.id);
  }
  await container?.cerrar();
  await run.finish();
}, 180_000);

const auth = async (s: TestStaff) => ({ Authorization: `Bearer ${(await run.factory.session(s)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;
const action = (b: TestBooking, what: string) => api(`/personal/asignaciones/${b.bookingId}/${what}`);

const row = async (b: TestBooking) => (await run.pool.query<{
  estado_reserva: string; fecha_confirmacion_recepcion: Date | null; hora_inicio_real: Date | null; hora_fin_real: Date | null; notas_cierre: string | null;
}>('select estado_reserva, fecha_confirmacion_recepcion, hora_inicio_real, hora_fin_real, notas_cierre from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!;
const milestones = async (b: TestBooking) => (await run.pool.query<{ id_personal: string; evento_seguimiento: string; eta_minutos: number | null }>(
  'select id_personal, evento_seguimiento, eta_minutos from public.seguimiento where id_reserva = $1 order by fecha_evento, id_seguimiento', [b.bookingId])).rows;
const outbox = async (aggregateId: string) => (await run.pool.query<{ tipo_evento: string }>(
  'select tipo_evento from interno.outbox where id_agregado = $1 order by fecha_creacion, id', [aggregateId])).rows.map((r) => r.tipo_evento);

/** Reserva confirmada ya asignada a un personal verificado de la empresa, como la deja CP4.4. */
async function assigned(company?: TestCompany): Promise<{ company: TestCompany; staff: TestStaff; booking: TestBooking }> {
  const c = company ?? await run.factory.certifiedCompany();
  const staff = await run.factory.verifiedStaff(c);
  const booking = await run.factory.booking('confirmada', { company: c, staff });
  return { company: c, staff, booking };
}

describe('operación en campo del personal contra Supabase real', () => {
  it('PR-51-015 · de punta a punta: recepción, trayecto con ETA, llegada y cierre con 2 fotos; cada acción deja su hito con id_personal y su evento [RF-11, §7.1, CP5.1, S9]', async () => {
    const { staff, booking } = await assigned();
    const h = await auth(staff);

    const list = await request(app).get(api('/personal/asignaciones')).set(h);
    expect(list.status).toBe(200);
    expect(list.body.elementos.map((a: { idReserva: string }) => a.idReserva)).toEqual([booking.bookingId]);
    const detail = await request(app).get(api(`/personal/asignaciones/${booking.bookingId}`)).set(h);
    expect(detail.body).toMatchObject({ estado: 'confirmada', direccion: { calle: expect.any(String), ciudad: expect.any(String) }, evidencias: [] });

    expect((await request(app).post(action(booking, 'confirmar-recepcion')).set(h)).status).toBe(200);
    const trip = await request(app).post(action(booking, 'iniciar-trayecto')).set(h).send({ etaMinutos: 25 });
    expect(trip.status).toBe(200);
    expect(trip.body.estado).toBe('en_camino');
    const arrival = await request(app).post(action(booking, 'registrar-llegada')).set(h);
    expect(arrival.status).toBe(200);
    expect(arrival.body.estado).toBe('en_ejecucion');

    const done = await request(app).post(action(booking, 'completar')).set(h)
      .field('notasCierre', 'Cocina y baños listos')
      .attach('fotos', await jpegWithExif(), 'cocina.jpg').attach('fotos', await pngImage(), 'bano.png');
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ estado: 'completada', notasCierre: 'Cocina y baños listos' });
    expect(done.body.evidencias).toHaveLength(2);

    const saved = await row(booking);
    expect(saved.estado_reserva).toBe('completada');
    expect(saved.fecha_confirmacion_recepcion).not.toBeNull();
    expect(saved.hora_inicio_real).not.toBeNull();
    expect(saved.hora_fin_real).not.toBeNull();
    expect(await milestones(booking)).toEqual([
      { id_personal: staff.profileId, evento_seguimiento: 'recepcion_confirmada', eta_minutos: null },
      { id_personal: staff.profileId, evento_seguimiento: 'en_camino', eta_minutos: 25 },
      { id_personal: staff.profileId, evento_seguimiento: 'llegada', eta_minutos: null },
      { id_personal: staff.profileId, evento_seguimiento: 'inicio_limpieza', eta_minutos: null },
      { id_personal: staff.profileId, evento_seguimiento: 'fin_limpieza', eta_minutos: null },
      { id_personal: staff.profileId, evento_seguimiento: 'completada', eta_minutos: null },
    ]);
    expect(await outbox(booking.bookingId)).toEqual(['recepcion_confirmada', 'personal_en_camino', 'servicio_iniciado', 'servicio_completado']);
  }, 180_000);

  it('PR-51-016 · las evidencias: ruta cifrada en la base, bajo la carpeta de la empresa, sin EXIF y servidas solo con URL firmada [RS-15, RS-16, S10, S11]', async () => {
    const { company, staff, booking } = await assigned();
    await run.pool.query("update public.reserva set estado_reserva = 'en_camino', fecha_confirmacion_recepcion = now() where id_reserva = $1", [booking.bookingId]);
    await run.pool.query("update public.reserva set estado_reserva = 'en_ejecucion', hora_inicio_real = now() where id_reserva = $1", [booking.bookingId]);
    const res = await request(app).post(action(booking, 'completar')).set(await auth(staff)).attach('fotos', await jpegWithExif(), 'foto.jpg');
    expect(res.status).toBe(200);

    const stored = (await run.pool.query<{ archivo_url: string }>('select archivo_url from public.evidencia_reserva where id_reserva = $1', [booking.bookingId])).rows;
    expect(stored).toHaveLength(1);
    expect(stored[0]!.archivo_url.startsWith('v1:')).toBe(true);
    const path = cipher.descifrar(stored[0]!.archivo_url, EVIDENCE_PATH_CONTEXT);
    expect(path.startsWith(`empresas/${company.companyId}/reservas/${booking.bookingId}/`)).toBe(true);

    const url: string = res.body.evidencias[0];
    expect(url).toMatch(/token=/);
    const download = await fetch(url);
    expect(download.status).toBe(200);
    expect(await exifOf(Buffer.from(await download.arrayBuffer()))).toBeUndefined();
  }, 180_000);

  it('PR-51-017 · completar sin haber iniciado → 409 y nada cambia; con un PDF → 400; sin fotos → 400 [CP5.1, S9, S11]', async () => {
    const { staff, booking } = await assigned();
    const h = await auth(staff);
    await request(app).post(action(booking, 'confirmar-recepcion')).set(h);
    const early = await request(app).post(action(booking, 'completar')).set(h).attach('fotos', await pngImage(), 'foto.png');
    expect(early.status).toBe(409);
    expect(early.body.error.codigo).toBe('transicion_no_permitida');
    expect((await row(booking)).estado_reserva).toBe('confirmada');

    await run.pool.query("update public.reserva set estado_reserva = 'en_camino' where id_reserva = $1", [booking.bookingId]);
    await run.pool.query("update public.reserva set estado_reserva = 'en_ejecucion', hora_inicio_real = now() where id_reserva = $1", [booking.bookingId]);
    const pdf = await request(app).post(action(booking, 'completar')).set(h).attach('fotos', minimalPdf(), 'foto.jpg');
    expect(pdf.status).toBe(400);
    expect(pdf.body.error.codigo).toBe('evidencia_no_imagen');
    const none = await request(app).post(action(booking, 'completar')).set(h).field('notasCierre', 'Sin fotos');
    expect(none.status).toBe(400);
    expect((await row(booking)).estado_reserva).toBe('en_ejecucion');
    expect((await run.pool.query('select 1 from public.evidencia_reserva where id_reserva = $1', [booking.bookingId])).rowCount).toBe(0);
  }, 180_000);

  it('PR-51-018 · otro personal (aun de la misma empresa) recibe 404 al ver o mover la asignación, y no la ve en su lista [RF-11, RS-07, S3]', async () => {
    const { company, booking } = await assigned();
    const colleague = await run.factory.verifiedStaff(company);
    const h = await auth(colleague);
    expect((await request(app).get(api(`/personal/asignaciones/${booking.bookingId}`)).set(h)).status).toBe(404);
    expect((await request(app).post(action(booking, 'confirmar-recepcion')).set(h)).status).toBe(404);
    expect((await request(app).post(action(booking, 'incidencias')).set(h).send({ tipo: 'otro', descripcion: 'No es mía' })).status).toBe(404);
    expect((await request(app).get(api('/personal/asignaciones')).set(h)).body.total).toBe(0);
    expect((await row(booking)).fecha_confirmacion_recepcion).toBeNull();
    expect(await milestones(booking)).toEqual([]);
  }, 180_000);

  it('PR-51-019 · un personal no verificado recibe 403 en las asignaciones, pero sí reenvía sus documentos (D-31) y queda pendiente [CP5.1, D-31, S2]', async () => {
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    await run.pool.query("update public.personal set estado_verificacion = 'rechazada' where id_personal = $1", [staff.profileId]);
    const h = await auth(staff);
    const denied = await request(app).get(api('/personal/asignaciones')).set(h);
    expect(denied.status).toBe(403);
    expect(denied.body.error.codigo).toBe('personal_no_verificado');

    const resent = await request(app).post(api('/personal/documentos')).set(h)
      .attach('cedula', await pngImage(), 'cedula.png').attach('antecedentes_penales', minimalPdf(), 'antecedentes.pdf');
    expect(resent.status).toBe(201);
    expect(resent.body).toMatchObject({ idPersonal: staff.profileId, estadoVerificacion: 'pendiente' });
    expect(await outbox(staff.profileId)).toEqual(['verificacion_pendiente']);
  }, 180_000);

  it('PR-51-020 · incidencias: en confirmada → 409; en camino se registra con su personal, encola incidencia_reportada y aparece en su lista [RF-11, CP5.1, S9]', async () => {
    const { staff, booking } = await assigned();
    const h = await auth(staff);
    const early = await request(app).post(action(booking, 'incidencias')).set(h).send({ tipo: 'acceso_denegado', descripcion: 'Portón cerrado' });
    expect(early.status).toBe(409);
    expect(early.body.error.codigo).toBe('incidencia_no_permitida');

    await request(app).post(action(booking, 'confirmar-recepcion')).set(h);
    await request(app).post(action(booking, 'iniciar-trayecto')).set(h).send({ etaMinutos: 10 });
    const created = await request(app).post(action(booking, 'incidencias')).set(h).send({ tipo: 'acceso_denegado', descripcion: 'Portón cerrado' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ idReserva: booking.bookingId, tipo: 'acceso_denegado', estado: 'abierta', codigoReserva: booking.code });
    const saved = (await run.pool.query<{ id_personal: string; estado: string }>('select id_personal, estado from public.incidencia where id_incidencia = $1', [created.body.idIncidencia])).rows[0]!;
    expect(saved).toEqual({ id_personal: staff.profileId, estado: 'abierta' });
    expect(await outbox(created.body.idIncidencia)).toEqual(['incidencia_reportada']);
    const mine = await request(app).get(api('/personal/incidencias')).set(h);
    expect(mine.body.elementos.map((i: { idIncidencia: string }) => i.idIncidencia)).toEqual([created.body.idIncidencia]);
    expect((await row(booking)).estado_reserva).toBe('en_camino');
  }, 180_000);

  it('PR-51-021 · iniciar el trayecto sin confirmar la recepción → 409; con coordenadas en el cuerpo → 400 y nada cambia [RN-13, S9, S5]', async () => {
    const { staff, booking } = await assigned();
    const h = await auth(staff);
    const early = await request(app).post(action(booking, 'iniciar-trayecto')).set(h).send({ etaMinutos: 15 });
    expect(early.status).toBe(409);
    expect(early.body.error.codigo).toBe('recepcion_no_confirmada');
    await request(app).post(action(booking, 'confirmar-recepcion')).set(h);
    const withPosition = await request(app).post(action(booking, 'iniciar-trayecto')).set(h).send({ etaMinutos: 15, lat: 18.47, lng: -69.9 });
    expect(withPosition.status).toBe(400);
    expect((await row(booking)).estado_reserva).toBe('confirmada');
    expect((await milestones(booking)).map((m) => m.evento_seguimiento)).toEqual(['recepcion_confirmada']);
  }, 180_000);
});
