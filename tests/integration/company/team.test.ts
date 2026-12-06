import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { STAFF_DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/staff-verifications.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestCompany } from '../../support/factories.js';
import { minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Equipo de la empresa de punta a punta (CP4.2, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que creó la API en las empresas de la corrida: personal y responsables (con su credencial), verificaciones,
  // eventos y archivos. Los ids repetidos con la fábrica no estorban (el borrado es por id).
  const companies = run.registry.rows('public.empresa');
  const staff = (await run.pool.query<{ id: string; id_auth: string | null }>(
    `select p.id_personal as id, p.id_auth from public.personal p join public.zona_empresa z using (id_zona_empresa)
      where z.id_empresa = any($1::uuid[])`, [companies])).rows;
  for (const s of staff) {
    run.registry.addRow('public.personal', s.id);
    if (s.id_auth) run.registry.addAuthUser(s.id_auth);
  }
  const managers = (await run.pool.query<{ id: string; id_auth: string | null }>(
    'select id_responsable as id, id_auth from public.responsable_empresa where id_empresa = any($1::uuid[])', [companies])).rows;
  for (const m of managers) {
    run.registry.addRow('public.responsable_empresa', m.id);
    if (m.id_auth) run.registry.addAuthUser(m.id_auth);
  }
  const staffIds = staff.map((s) => s.id);
  for (const r of (await run.pool.query<{ id: string }>('select id_verificacion_personal as id from public.verificacion_personal where id_personal = any($1::uuid[])', [staffIds])).rows) {
    run.registry.addRow('public.verificacion_personal', r.id);
  }
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [staffIds])).rows) run.registry.addRow('interno.outbox', r.id);
  const cipher = new FieldCipher(run.config.encryptionKey);
  const docs = await run.pool.query<{ archivo_url: string }>(
    `select d.archivo_url from public.documento_verificacion_personal d join public.verificacion_personal v using (id_verificacion_personal)
      where v.id_personal = any($1::uuid[])`, [staffIds]);
  for (const d of docs.rows) run.registry.addFile('documentos-verificacion', cipher.decrypt(d.archivo_url, STAFF_DOCUMENT_PATH_CONTEXT));
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (c: TestCompany) => ({ Authorization: `Bearer ${(await run.factory.session(c.manager)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;
const testEmail = (who: string) => `${who}.${randomUUID().slice(0, 8)}.${run.runId}@pruebas.poppins.invalid`;

async function createStaff(company: TestCompany, overrides: Record<string, unknown> = {}, files = true) {
  const category = await run.factory.category();
  const data = {
    nombres: 'Ana', apellidos: `[PRUEBA ${run.runId}] Gómez`, correo: testEmail('personal'), contrasena: 'Ejemplo2026', versionPolitica: `prueba-${run.runId}`,
    idZona: company.zoneId, categorias: [category], horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }], ...overrides,
  };
  let req = request(app).post(api('/empresa/personal')).set(await auth(company)).field('datos', JSON.stringify(data));
  if (files) req = req.attach('cedula', await pngImage(), 'cedula.png').attach('antecedentes_penales', minimalPdf(), 'antecedentes.pdf');
  return { res: await req, category, datos: data };
}

describe('equipo de la empresa contra Supabase real', () => {
  it('PR-42-010 · crear personal: queda pendiente y no asignable, con categorías, horario, verificación con sus 2 documentos cifrados en el bucket privado y outbox verificacion_pendiente [D-31, RF-08]', async () => {
    const company = await run.factory.certifiedCompany();
    const { res, category } = await createStaff(company);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      estadoVerificacion: 'pendiente', estadoCuenta: 'activa', asignable: false, zona: { idZona: company.zoneId },
      categorias: [category], horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }],
      verificaciones: [{ estado: 'pendiente', documentos: ['antecedentes_penales', 'cedula'] }],
    });
    const staffId: string = res.body.idPersonal;
    const docs = await run.pool.query<{ archivo_url: string }>(
      `select d.archivo_url from public.documento_verificacion_personal d join public.verificacion_personal v using (id_verificacion_personal)
        where v.id_personal = $1`, [staffId]);
    expect(docs.rows).toHaveLength(2);
    const cipher = new FieldCipher(run.config.encryptionKey);
    for (const d of docs.rows) {
      expect(d.archivo_url).not.toContain('empresas/'); // cifrado en reposo (RS-15)
      expect(await run.adapters.storage.exists('documentos-verificacion', cipher.decrypt(d.archivo_url, STAFF_DOCUMENT_PATH_CONTEXT))).toBe(true);
    }
    const events = await run.pool.query("select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'verificacion_pendiente'", [staffId]);
    expect(events.rows[0]).toEqual({ n: 1 });
    const list = await request(app).get(api('/empresa/personal')).set(await auth(company));
    expect(list.body.find((s: { idPersonal: string }) => s.idPersonal === staffId)).toMatchObject({ asignable: false });
  }, 120_000);

  it('PR-42-011 · la zona debe ser de la empresa: una zona de otra empresa es 400 zona_invalida y no queda personal; sin documentos es 400 [CP4.2, S5, S11]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const { res, datos: data } = await createStaff(company, { idZona: other.zoneId });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ codigo: 'invalid_zone', mensaje: 'La zona no pertenece a la empresa' });
    expect((await run.pool.query('select count(*)::int as n from public.personal where correo = $1', [data.correo])).rows[0]).toEqual({ n: 0 });
    const noFiles = await createStaff(company, {}, false);
    expect(noFiles.res.status).toBe(400);
    expect(noFiles.res.body.error.codigo).toBe('incomplete_documents');
  }, 120_000);

  it('PR-42-012 · jerarquía y propiedad: el responsable de otra empresa recibe 404 sobre este personal; un responsable no se gestiona por las rutas de personal (404); invitar a otro responsable lo deja invitado [§6.2, RS-07, S3]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const intruder = await auth(other);
    expect((await request(app).get(api(`/empresa/personal/${staff.profileId}`)).set(intruder)).status).toBe(404);
    expect((await request(app).post(api(`/empresa/personal/${staff.profileId}/suspender`)).set(intruder)).status).toBe(404);
    expect((await request(app).patch(api(`/empresa/personal/${staff.profileId}/credenciales`)).set(intruder).send({ contrasena: 'Robada2026x' })).status).toBe(404);

    const h = await auth(company);
    // El otro responsable de la misma empresa no es "personal": no se edita ni se suspende por aquí (§6.2).
    const invited = await request(app).post(api('/empresa/responsables')).set(h)
      .send({ nombres: 'Luis', apellidos: `[PRUEBA ${run.runId}] Pérez`, correo: testEmail('responsable'), contrasena: 'Ejemplo2026', versionPolitica: `prueba-${run.runId}` });
    expect(invited.status).toBe(201);
    expect(invited.body).toMatchObject({ estado: 'invitado', fechaActivacion: null });
    expect((await request(app).patch(api(`/empresa/personal/${invited.body.idResponsable}/credenciales`)).set(h).send({ contrasena: 'Cambio2026x' })).status).toBe(404);
    expect((await request(app).post(api(`/empresa/personal/${company.manager.profileId}/suspender`)).set(h)).status).toBe(404);
    const managers = await request(app).get(api('/empresa/responsables')).set(h);
    expect(managers.body.map((m: { idResponsable: string }) => m.idResponsable)).toEqual(expect.arrayContaining([company.manager.profileId, invited.body.idResponsable]));
  }, 120_000);

  it('PR-42-013 · editar: disponibilidad, categorías y horario; una zona de otra empresa o un horario solapado es 400; el personal verificado y disponible es asignable [CP4.2]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const h = await auth(company);
    expect((await request(app).get(api(`/empresa/personal/${staff.profileId}`)).set(h)).body).toMatchObject({ estadoVerificacion: 'aprobada', asignable: true });
    const category = await run.factory.category();
    const updated = await request(app).patch(api(`/empresa/personal/${staff.profileId}`)).set(h)
      .send({ estadoDisponibilidad: 'vacaciones', categorias: [category], horarios: [{ dia: 2, horaInicio: '09:00', horaFin: '13:00' }, { dia: 2, horaInicio: '14:00', horaFin: '18:00' }] });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ estadoDisponibilidad: 'vacaciones', asignable: false, categorias: [category] });
    expect(updated.body.horarios).toHaveLength(2);
    const foreignZone = await request(app).patch(api(`/empresa/personal/${staff.profileId}`)).set(h).send({ idZona: other.zoneId });
    expect(foreignZone.status).toBe(400);
    expect(foreignZone.body.error.codigo).toBe('invalid_zone');
    const overlap = await request(app).patch(api(`/empresa/personal/${staff.profileId}`)).set(h)
      .send({ horarios: [{ dia: 3, horaInicio: '08:00', horaFin: '12:00' }, { dia: 3, horaInicio: '11:00', horaFin: '15:00' }] });
    expect(overlap.status).toBe(400);
    expect(overlap.body.error.codigo).toBe('invalid_schedule');
  }, 120_000);

  it('PR-42-014 · suspender, reactivar, cambiar credenciales y eliminar al personal vía el servicio de cuentas; con historial (verificación) se anonimiza [§6.2, D-22, CP4.2]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const { res } = await createStaff(company);
    const staffId: string = res.body.idPersonal;
    const status = async () => (await run.pool.query<{ estado_cuenta: string; correo: string; id_auth: string | null }>(
      'select estado_cuenta, correo, id_auth from public.personal where id_personal = $1', [staffId])).rows[0]!;
    expect((await request(app).post(api(`/empresa/personal/${staffId}/suspender`)).set(h)).status).toBe(204);
    expect((await status()).estado_cuenta).toBe('suspendida');
    expect((await request(app).post(api(`/empresa/personal/${staffId}/reactivar`)).set(h)).status).toBe(204);
    expect((await status()).estado_cuenta).toBe('activa');
    const newEmail = testEmail('personal-nuevo');
    expect((await request(app).patch(api(`/empresa/personal/${staffId}/credenciales`)).set(h).send({ correo: newEmail })).status).toBe(204);
    expect((await status()).correo).toBe(newEmail.toLowerCase()); // el correo se normaliza a minúsculas
    const removed = await request(app).delete(api(`/empresa/personal/${staffId}`)).set(h);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ resultado: 'anonimizado' });
    expect(await status()).toMatchObject({ estado_cuenta: 'suspendida', id_auth: null });
  }, 120_000);

  it('PB-23 · PR-42-015 · documentos: un personal verificado no los reemplaza (409); con una verificación pendiente un segundo envío reemplaza los documentos de esa misma verificación (201, sin abrir otra); uno rechazado reenvía y abre una verificación nueva y vuelve a pendiente [D-31, RF-12]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const verified = await run.factory.verifiedStaff(company);
    const attach = (id: string) => request(app).post(api(`/empresa/personal/${id}/documentos`)).set(h)
      .attach('cedula', minimalPdf(), 'c.pdf').attach('antecedentes_penales', minimalPdf(), 'a.pdf');
    const refused = await attach(verified.profileId);
    expect(refused.status).toBe(409);
    expect(refused.body.error.codigo).toBe('staff_verified');

    const { res } = await createStaff(company);
    const staffId: string = res.body.idPersonal;
    // PB-23: ya hay una verificación pendiente; un segundo envío no abre otra (M-019): cambia los documentos de esa misma.
    const documents = async () => (await run.pool.query<{ id: string; archivo_url: string }>(
      `select d.id_verificacion_personal as id, d.archivo_url from public.documento_verificacion_personal d
         join public.verificacion_personal v using (id_verificacion_personal) where v.id_personal = $1 order by d.archivo_url`, [staffId])).rows;
    const before = await documents();
    expect(before).toHaveLength(2);
    const second = await attach(staffId);
    expect(second.status).toBe(201);
    expect(second.body.estadoVerificacion).toBe('pendiente');
    expect(second.body.verificaciones).toHaveLength(1);
    expect((await run.pool.query<{ n: number }>('select count(*)::int as n from public.verificacion_personal where id_personal = $1', [staffId])).rows[0]!.n).toBe(1);
    const after = await documents();
    expect(after).toHaveLength(2);
    expect(new Set(after.map((d) => d.id))).toEqual(new Set(before.map((d) => d.id)));
    expect(after.some((d) => before.some((b) => b.archivo_url === d.archivo_url))).toBe(false);
    await run.pool.query("update public.personal set estado_verificacion = 'rechazada' where id_personal = $1", [staffId]);
    // M-019: solo una verificación pendiente por personal; la anterior se decide antes de reenviar.
    const admin = await run.factory.admin('operaciones');
    await run.pool.query("update public.verificacion_personal set estado_verificacion = 'rechazada', id_administrador = $2, fecha_decision = now() where id_personal = $1", [staffId, admin.profileId]);
    const resent = await attach(staffId);
    expect(resent.status).toBe(201);
    expect(resent.body.estadoVerificacion).toBe('pendiente');
    expect(resent.body.verificaciones).toHaveLength(2);
  }, 120_000);
});
