import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/company-verifications.pg.js';
import { STAFF_DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/staff-verifications.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAdmin, TestCompany, TestStaff } from '../../support/factories.js';
import { minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Certificación de empresas y verificación de personal de punta a punta (CP6.1, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;
let cipher: FieldCipher;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
  cipher = new FieldCipher(run.config.encryptionKey);
}, 60_000);

afterAll(async () => {
  // Certificar o rechazar encola empresa_certificada, personal_aprobado, etc. (CO-7): se registran para que la limpieza los borre.
  const aggregates = [...run.registry.rows('public.empresa'), ...run.registry.rows('public.personal')];
  if (aggregates.length > 0) {
    for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [aggregates])).rows) {
      run.registry.addRow('interno.outbox', r.id);
    }
  }
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (account: TestAdmin | TestCompany['manager']) => ({ Authorization: `Bearer ${(await run.factory.session(account)).accessToken}` });
const auditRows = async (adminId: string, entityId: string) => (await run.pool.query<{ accion: string; entidad_afectada: string }>(
  'select accion, entidad_afectada from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2 order by fecha_creacion',
  [adminId, entityId])).rows;

/** Empresa pendiente con un envío pendiente, un documento real en el bucket y un responsable invitado (D-30). */
async function pendingCompany(): Promise<{ company: TestCompany; verificationId: string; documentId: string }> {
  const company = await run.factory.certifiedCompany();
  await run.factory.setCompanyStatus(company, 'pendiente');
  await run.pool.query("update public.empresa set fecha_certificacion = null where id_empresa = $1", [company.companyId]);
  await run.pool.query("update public.responsable_empresa set estado_cuenta = 'invitado', fecha_activacion = null where id_responsable = $1", [company.manager.profileId]);
  const verificationId = (await run.pool.query<{ id: string }>(
    'insert into public.verificacion_empresa (id_empresa) values ($1) returning id_verificacion_empresa as id', [company.companyId])).rows[0]!.id;
  run.registry.addRow('public.verificacion_empresa', verificationId);
  const path = `empresas/${company.companyId}/rnc-${randomUUID()}.pdf`;
  await container.adapters.storage.upload('documentos-verificacion', path, minimalPdf(), 'application/pdf');
  run.registry.addFile('documentos-verificacion', path);
  const documentId = (await run.pool.query<{ id: string }>(
    `insert into public.documento_verificacion_empresa (id_verificacion_empresa, tipo, archivo_url) values ($1, 'rnc', $2)
     returning id_documento_empresa as id`, [verificationId, cipher.encrypt(path, DOCUMENT_PATH_CONTEXT)])).rows[0]!.id;
  run.registry.addRow('public.documento_verificacion_empresa', documentId);
  return { company, verificationId, documentId };
}

/** Personal pendiente con un envío pendiente y su cédula en el bucket. */
async function pendingStaff(company: TestCompany): Promise<{ staff: TestStaff; verificationId: string; documentId: string }> {
  const staff = await run.factory.verifiedStaff(company);
  await run.pool.query("update public.personal set estado_verificacion = 'pendiente' where id_personal = $1", [staff.profileId]);
  const verificationId = (await run.pool.query<{ id: string }>(
    'insert into public.verificacion_personal (id_personal) values ($1) returning id_verificacion_personal as id', [staff.profileId])).rows[0]!.id;
  run.registry.addRow('public.verificacion_personal', verificationId);
  const path = `empresas/${company.companyId}/personal/${randomUUID()}.png`;
  await container.adapters.storage.upload('documentos-verificacion', path, await pngImage(), 'image/png');
  run.registry.addFile('documentos-verificacion', path);
  const documentId = (await run.pool.query<{ id: string }>(
    `insert into public.documento_verificacion_personal (id_verificacion_personal, tipo, archivo_url) values ($1, 'cedula', $2)
     returning id_documento_personal as id`, [verificationId, cipher.encrypt(path, STAFF_DOCUMENT_PATH_CONTEXT)])).rows[0]!.id;
  run.registry.addRow('public.documento_verificacion_personal', documentId);
  return { staff, verificationId, documentId };
}

describe('certificación y verificación contra Supabase real', () => {
  it('PR-61-007 · certificar: la empresa queda certificada con fecha, el envío aprobado con el administrador, el responsable invitado activo y una fila en la bitácora [RF-12, D-30, S15]', async () => {
    const { company, verificationId } = await pendingCompany();
    const operations = await run.factory.admin('operaciones');
    const h = await bearer(operations);

    const pending = await request(app).get(api('/admin/empresas')).set(h).query({ estado: 'pendiente', limite: 50 });
    expect(pending.status).toBe(200);
    const res = await request(app).post(api(`/admin/empresas/${company.companyId}/certificar`)).set(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'certificada', verificacionPendiente: false, fechaCertificacion: expect.any(String) });

    const v = (await run.pool.query<{ estado_verificacion: string; id_administrador: string; fecha_decision: Date | null }>(
      'select estado_verificacion, id_administrador, fecha_decision from public.verificacion_empresa where id_verificacion_empresa = $1', [verificationId])).rows[0]!;
    expect(v).toMatchObject({ estado_verificacion: 'aprobada', id_administrador: operations.profileId });
    expect(v.fecha_decision).not.toBeNull();
    const manager = (await run.pool.query<{ estado_cuenta: string }>('select estado_cuenta from public.responsable_empresa where id_responsable = $1', [company.manager.profileId])).rows[0]!;
    expect(manager.estado_cuenta).toBe('activo');
    expect(await auditRows(operations.profileId, company.companyId)).toEqual([{ accion: 'certificar_empresa', entidad_afectada: 'empresa' }]);
    expect((await request(app).post(api(`/admin/empresas/${company.companyId}/certificar`)).set(h)).status).toBe(409);
  }, 180_000);

  it('PR-61-008 · documentos: soporte y finanzas → 403; operaciones recibe una URL firmada que vence a los 5 minutos y la lectura queda en la bitácora [RS-15, RS-16, S2, S11, S15]', async () => {
    const { documentId } = await pendingCompany();
    for (const level of ['soporte', 'finanzas'] as const) {
      const other = await run.factory.admin(level);
      const denied = await request(app).get(api(`/admin/documentos/empresa/${documentId}/url`)).set(await bearer(other));
      expect(denied.status, level).toBe(403);
    }
    const operations = await run.factory.admin('operaciones');
    const res = await request(app).get(api(`/admin/documentos/empresa/${documentId}/url`)).set(await bearer(operations));
    expect(res.status).toBe(200);
    expect(res.body.expiraEnSegundos).toBe(300);
    const token = new URL(res.body.url).searchParams.get('token')!;
    const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { iat: number; exp: number };
    expect(claims.exp - claims.iat).toBe(300);
    expect((await fetch(res.body.url)).status).toBe(200);
    expect(await auditRows(operations.profileId, documentId)).toEqual([{ accion: 'ver_documento', entidad_afectada: 'documento_verificacion_empresa' }]);
  }, 180_000);

  it('PR-61-009 · verificación de personal: aparece en la lista de pendientes; aprobar lo deja verificado y rechazar a otro lo deja rechazado, cada decisión con su fila en la bitácora [RF-12, RN-04, S15]', async () => {
    const company = await run.factory.certifiedCompany();
    const first = await pendingStaff(company);
    const second = await pendingStaff(company);
    const superadmin = await run.factory.admin('superadmin');
    const h = await bearer(superadmin);

    const list = await request(app).get(api('/admin/verificaciones')).set(h).query({ tipo: 'personal', estado: 'pendiente', limite: 50 });
    expect(list.status).toBe(200);
    expect(list.body.total).toBeGreaterThanOrEqual(2);
    const detail = await request(app).get(api(`/admin/verificaciones/personal/${first.verificationId}`)).set(h);
    expect(detail.body).toMatchObject({ vigente: true, personal: { idPersonal: first.staff.profileId }, documentos: [{ idDocumento: first.documentId, tipo: 'cedula' }] });

    expect((await request(app).post(api(`/admin/verificaciones/personal/${first.verificationId}/aprobar`)).set(h)).status).toBe(200);
    const rejected = await request(app).post(api(`/admin/verificaciones/personal/${second.verificationId}/rechazar`)).set(h).send({ observaciones: 'Cédula ilegible' });
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({ estado: 'rechazada', observaciones: 'Cédula ilegible', personal: { estadoVerificacion: 'rechazada' } });

    const status = async (s: TestStaff) => (await run.pool.query<{ estado_verificacion: string }>('select estado_verificacion from public.personal where id_personal = $1', [s.profileId])).rows[0]!.estado_verificacion;
    expect(await status(first.staff)).toBe('aprobada');
    expect(await status(second.staff)).toBe('rechazada');
    expect(await auditRows(superadmin.profileId, first.verificationId)).toEqual([{ accion: 'aprobar_personal', entidad_afectada: 'verificacion_personal' }]);
    expect(await auditRows(superadmin.profileId, second.verificationId)).toEqual([{ accion: 'rechazar_personal', entidad_afectada: 'verificacion_personal' }]);
    expect((await request(app).post(api(`/admin/verificaciones/personal/${first.verificationId}/aprobar`)).set(h)).status).toBe(409);
  }, 180_000);

  it('PR-61-010 · suspender deja a la empresa de solo lectura para su responsable (D-30) y reactivar la devuelve; ambas en la bitácora [D-30, S15, S9]', async () => {
    const company = await run.factory.certifiedCompany();
    const operations = await run.factory.admin('operaciones');
    const h = await bearer(operations);
    const manager = await bearer(company.manager);

    const suspended = await request(app).post(api(`/admin/empresas/${company.companyId}/suspender`)).set(h).send({ motivo: 'Quejas sin resolver' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.estado).toBe('suspendida');
    expect((await request(app).get(api('/empresa/perfil')).set(manager)).status).toBe(200);
    const write = await request(app).post(api('/empresa/zonas')).set(manager).send({ zona: 'Naco', provincia: 'Distrito Nacional' });
    expect(write.status).toBe(403);
    expect(write.body.error.codigo).toBe('company_suspended');

    expect((await request(app).post(api(`/admin/empresas/${company.companyId}/reactivar`)).set(h)).body.estado).toBe('certificada');
    expect((await auditRows(operations.profileId, company.companyId)).map((r) => r.accion)).toEqual(['suspender_empresa', 'reactivar_empresa']);
    expect((await request(app).post(api(`/admin/empresas/${company.companyId}/reactivar`)).set(h)).status).toBe(409);
  }, 180_000);
});
