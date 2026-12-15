import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { createServiceClient } from '../../../src/infrastructure/adapters/supabase/client.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/company-verifications.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import { exifOf, fakeExecutable, jpegWithExif, minimalPdf, pngImage } from '../../support/files.js';
import { signIn } from '../../support/sessions.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * Registro de punta a punta con la app real (CP2.4, "Completo cuando"). Lo que crea la API se anota en el registro
 * de la corrida para que la limpieza lo borre. Quedan, por diseño, los consentimientos (`version_politica =
 * prueba-<corrida>`, id_auth nulo al borrar la credencial): poppins_api no puede borrarlos (M-001).
 */
let run: TestRunContext;
let container: Container;
let app: Express;
const PASSWORD = 'Clave-Prueba-2026'; // gitleaks:allow (ficticia)

const policy = () => `prueba-${run.runId}`;
const email = (kind: string) => `${kind}.${Date.now()}.${run.runId}@pruebas.poppins.invalid`.toLowerCase();
const sessionConfig = () => ({ supabaseUrl: run.config.supabase.url, anonKey: run.config.supabase.anonKey });

async function authUserByEmail(address: string): Promise<string | undefined> {
  const admin = createServiceClient({ url: run.config.supabase.url, serviceRoleKey: run.config.supabase.serviceRoleKey }).auth.admin;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const found = data.users.find((u) => u.email === address);
    if (found || data.users.length < 1000) return found?.id;
  }
}

/** Anota lo que registró la API: perfil y credencial del hogar. */
async function trackHousehold(profileId: string): Promise<string> {
  const authId = (await run.pool.query<{ id_auth: string }>('select id_auth from public.usuario where id_usuario = $1', [profileId])).rows[0]!.id_auth;
  run.registry.addAuthUser(authId);
  run.registry.addRow('public.usuario', profileId);
  return authId;
}

/** Anota lo que registró la API para una empresa: empresa, responsable, verificación, outbox, archivos y credencial. */
async function trackCompany(companyId: string, managerId: string): Promise<{ paths: string[] }> {
  run.registry.addRow('public.empresa', companyId);
  run.registry.addRow('public.responsable_empresa', managerId);
  const authId = (await run.pool.query<{ id_auth: string }>('select id_auth from public.responsable_empresa where id_responsable = $1', [managerId])).rows[0]!.id_auth;
  run.registry.addAuthUser(authId);
  const verification = (await run.pool.query<{ id: string }>('select id_verificacion_empresa as id from public.verificacion_empresa where id_empresa = $1', [companyId])).rows[0]!.id;
  run.registry.addRow('public.verificacion_empresa', verification);
  for (const row of (await run.pool.query<{ id: string }>("select id from interno.outbox where agregado = 'empresa' and id_agregado = $1", [companyId])).rows) {
    run.registry.addRow('interno.outbox', row.id);
  }
  const cipher = new FieldCipher(run.config.encryptionKey);
  const docs = await run.pool.query<{ archivo_url: string }>(
    'select archivo_url from public.documento_verificacion_empresa where id_verificacion_empresa = $1', [verification]);
  const paths = docs.rows.map((d) => cipher.decrypt(d.archivo_url, DOCUMENT_PATH_CONTEXT));
  for (const p of paths) run.registry.addFile('documentos-verificacion', p);
  return { paths };
}

async function companyRequest(rnc: string, managerEmail: string, rncFile: Buffer = minimalPdf()) {
  const data = {
    empresa: {
      razonSocial: `[PRUEBA ${run.runId}] Limpia SRL`, nombreComercial: `[PRUEBA ${run.runId}] Limpia`, rnc,
      correoEmpresarial: email('empresa'), telefono: '809-555-0000', direccionFiscal: 'Calle de Prueba 3',
    },
    zonas: [{ zona: 'Piantini', provincia: 'Distrito Nacional' }, { zona: 'Naco', provincia: 'Distrito Nacional' }],
    responsable: { nombres: 'Rosa', apellidos: 'Responsable', correo: managerEmail, contrasena: PASSWORD },
    versionPolitica: policy(),
  };
  return request(app).post('/api/v1/registro/empresa').field('datos', JSON.stringify(data))
    .attach('rnc', rncFile, 'rnc.pdf')
    .attach('poliza', await pngImage(), 'poliza.png')
    .attach('representante_legal', await jpegWithExif(), 'representante.jpg');
}

const uniqueRnc = () => String(Date.now()).slice(-9);

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  await container?.close();
  await run.finish();
}, 120_000);

describe('registro de punta a punta contra Supabase real', () => {
  it('PR-24-013 · registro de hogar: credencial con rol, perfil con teléfono, consentimiento; luego GET y PATCH /yo con su sesión [RF-01, CP2.4, RN-14, S12]', async () => {
    const address = email('hogar');
    const res = await request(app).post('/api/v1/registro/hogar').send({
      nombres: 'Ana', apellidos: 'Registro', correo: address, contrasena: PASSWORD, telefono: '809-555-1234', versionPolitica: policy(),
    });
    expect(res.status).toBe(201);
    const authId = await trackHousehold(res.body.idPerfil);
    expect((await run.adapters.authAdmin.get(authId))?.appMetadata).toEqual({ rol: 'hogar', id_perfil: res.body.idPerfil });
    expect((await run.pool.query('select rol, canal from interno.consentimiento where id_auth = $1 and version_politica = $2', [authId, policy()])).rows)
      .toEqual([{ rol: 'hogar', canal: 'app' }]);

    const { accessToken } = await signIn(sessionConfig(), address, PASSWORD);
    const me = await request(app).get('/api/v1/yo').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      rol: 'hogar', idPerfil: res.body.idPerfil, nombres: 'Ana', apellidos: 'Registro', correo: address, telefono: '809-555-1234', estadoCuenta: 'activa',
      versionPoliticaVigente: run.config.privacyPolicyVersion, versionPoliticaAceptada: policy(), fechaCreacion: expect.any(String),
    });
    // Verify fechaCreacion matches fecha_creacion from database
    const dbRow = (await run.pool.query<{ fecha_creacion: Date }>('select fecha_creacion from public.usuario where id_usuario = $1', [res.body.idPerfil])).rows[0]!;
    expect(new Date(me.body.fechaCreacion).getTime()).toBe(dbRow.fecha_creacion.getTime());
    const patched = await request(app).patch('/api/v1/yo').set('Authorization', `Bearer ${accessToken}`).send({ apellidos: 'Cambiado', telefono: null });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ apellidos: 'Cambiado', telefono: null });
    await request(app).post('/api/v1/yo/consentimiento').set('Authorization', `Bearer ${accessToken}`).send({ versionPolitica: `${policy()}-v2` }).expect(204);
  }, 120_000);

  it('PR-24-014 · registro de empresa: pendiente, 2 zonas, responsable invitado, verificación con 3 documentos cifrados en Storage, foto sin EXIF y evento verificacion_pendiente [RF-01, CP2.4, D-30, RS-15, RS-16]', async () => {
    const managerEmail = email('responsable');
    const res = await companyRequest(uniqueRnc(), managerEmail);
    expect(res.status).toBe(201);
    const { idEmpresa: companyId, idResponsable: managerId } = res.body as { idEmpresa: string; idResponsable: string };
    const { paths } = await trackCompany(companyId, managerId);

    const company = (await run.pool.query('select estado_operativo, (select count(*)::int from public.zona_empresa z where z.id_empresa = e.id_empresa) as zonas from public.empresa e where id_empresa = $1', [companyId])).rows[0];
    expect(company).toEqual({ estado_operativo: 'pendiente', zonas: 2 });
    expect((await run.pool.query('select estado_cuenta from public.responsable_empresa where id_responsable = $1', [managerId])).rows[0]).toEqual({ estado_cuenta: 'invitado' });
    const docs = await run.pool.query<{ tipo: string; archivo_url: string }>(
      'select d.tipo, d.archivo_url from public.documento_verificacion_empresa d join public.verificacion_empresa v using (id_verificacion_empresa) where v.id_empresa = $1 and v.estado_verificacion = $2', [companyId, 'pendiente']);
    expect(docs.rows.map((d) => d.tipo).sort()).toEqual(['poliza', 'representante_legal', 'rnc']);
    for (const d of docs.rows) expect(d.archivo_url.startsWith('v1:')).toBe(true);
    expect((await run.pool.query("select tipo_evento from interno.outbox where agregado = 'empresa' and id_agregado = $1", [companyId])).rows)
      .toEqual([{ tipo_evento: 'verificacion_pendiente' }]);

    const photoPath = paths.find((p) => p.endsWith('.jpg'))!;
    const url = await run.adapters.storage.signedUrl('documentos-verificacion', photoPath, 60);
    const stored = Buffer.from(await (await fetch(url)).arrayBuffer());
    expect(await exifOf(stored)).toBeUndefined();

    // D-30: con la empresa pendiente el responsable entra a /yo y ve el estado de su empresa.
    const { accessToken } = await signIn(sessionConfig(), managerEmail, PASSWORD);
    const me = await request(app).get('/api/v1/yo').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ rol: 'responsable', estadoCuenta: 'invitado', empresa: { idEmpresa: companyId, estado: 'pendiente' } });
  }, 120_000);

  it('PR-24-015 · un RNC repetido da 409 y no deja credencial huérfana; un ejecutable renombrado da 400 sin crear nada [CP2.4, S11]', async () => {
    const rnc = uniqueRnc();
    const first = await companyRequest(rnc, email('responsable'));
    expect(first.status).toBe(201);
    await trackCompany(first.body.idEmpresa, first.body.idResponsable);

    const secondEmail = email('responsable');
    const duplicated = await companyRequest(rnc, secondEmail);
    expect(duplicated.status).toBe(409);
    expect(duplicated.body.error.codigo).toBe('duplicate_company');
    expect(await authUserByEmail(secondEmail)).toBeUndefined();

    const exeEmail = email('responsable');
    const exe = await companyRequest(uniqueRnc(), exeEmail, fakeExecutable());
    expect(exe.status).toBe(400);
    expect(exe.body.error.codigo).toBe('file_type_not_allowed');
    expect(await authUserByEmail(exeEmail)).toBeUndefined();
  }, 120_000);

  it('PR-24-016 · la solicitud de supresión abre un ticket "otro" de prioridad baja a nombre del hogar [D-39, D-38]', async () => {
    const household = await run.factory.household();
    const { accessToken } = await run.factory.session(household);
    const res = await request(app).post('/api/v1/yo/solicitud-supresion').set('Authorization', `Bearer ${accessToken}`).send({ motivo: 'Prueba de supresión' });
    expect(res.status).toBe(201);
    // Se registra antes de cualquier aserción para que la limpieza lo borre aunque una falle.
    const ticket = (await run.pool.query<{ id_ticket: string; tipo: string; prioridad: string; estado_ticket: string }>(
      'select id_ticket, tipo, prioridad, estado_ticket from public.ticket_soporte where id_usuario = $1', [household.profileId])).rows[0]!;
    run.registry.addRow('public.ticket_soporte', ticket.id_ticket);
    // §7.2: TK- + 6 caracteres Crockford (CP3.5).
    expect(res.body.codigoTicket).toMatch(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(ticket).toMatchObject({ tipo: 'otro', prioridad: 'baja', estado_ticket: 'abierto' });
    expect((await run.pool.query('select count(*)::int as n from public.mensaje_ticket where id_ticket = $1', [ticket.id_ticket])).rows[0]).toEqual({ n: 1 });
  }, 120_000);

  it('PR-121-007 · GET /yo devuelve fechaCreacion igual a fecha_creacion de su tabla para los cuatro roles [BE-001]', async () => {
    // Test for hogar (usuario)
    const household = await run.factory.household();
    const { accessToken: hogarToken } = await run.factory.session(household);
    const hogarMe = await request(app).get('/api/v1/yo').set('Authorization', `Bearer ${hogarToken}`);
    expect(hogarMe.status).toBe(200);
    expect(hogarMe.body.fechaCreacion).toBeDefined();
    const hogarDb = (await run.pool.query<{ fecha_creacion: Date }>('select fecha_creacion from public.usuario where id_usuario = $1', [household.profileId])).rows[0]!;
    expect(new Date(hogarMe.body.fechaCreacion).getTime()).toBe(hogarDb.fecha_creacion.getTime());

    // Test for responsable (responsable_empresa)
    const company = await run.factory.certifiedCompany();
    const { accessToken: responsableToken } = await run.factory.session(company.manager);
    const responsableMe = await request(app).get('/api/v1/yo').set('Authorization', `Bearer ${responsableToken}`);
    expect(responsableMe.status).toBe(200);
    expect(responsableMe.body.fechaCreacion).toBeDefined();
    const responsableDb = (await run.pool.query<{ fecha_creacion: Date }>('select fecha_creacion from public.responsable_empresa where id_responsable = $1', [company.manager.profileId])).rows[0]!;
    expect(new Date(responsableMe.body.fechaCreacion).getTime()).toBe(responsableDb.fecha_creacion.getTime());

    // Test for personal
    const staff = await run.factory.verifiedStaff(company);
    const { accessToken: personalToken } = await run.factory.session(staff);
    const personalMe = await request(app).get('/api/v1/yo').set('Authorization', `Bearer ${personalToken}`);
    expect(personalMe.status).toBe(200);
    expect(personalMe.body.fechaCreacion).toBeDefined();
    const personalDb = (await run.pool.query<{ fecha_creacion: Date }>('select fecha_creacion from public.personal where id_personal = $1', [staff.profileId])).rows[0]!;
    expect(new Date(personalMe.body.fechaCreacion).getTime()).toBe(personalDb.fecha_creacion.getTime());

    // Test for administrador
    const admin = await run.factory.admin('operaciones');
    const { accessToken: adminToken } = await run.factory.session(admin);
    const adminMe = await request(app).get('/api/v1/yo').set('Authorization', `Bearer ${adminToken}`);
    expect(adminMe.status).toBe(200);
    expect(adminMe.body.fechaCreacion).toBeDefined();
    const adminDb = (await run.pool.query<{ fecha_creacion: Date }>('select fecha_creacion from public.administrador where id_administrador = $1', [admin.profileId])).rows[0]!;
    expect(new Date(adminMe.body.fechaCreacion).getTime()).toBe(adminDb.fecha_creacion.getTime());
  }, 120_000);
});
