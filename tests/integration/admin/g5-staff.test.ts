import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { STAFF_DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/staff-verifications.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G5 contra la base local: alta y edición de personal desde el administrador (PB-41). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que creó la API en las empresas de la corrida: personal con su credencial, verificaciones, eventos y archivos.
  const companies = run.registry.rows('public.empresa');
  const staff = (await run.pool.query<{ id: string; id_auth: string | null; foto_url: string | null }>(
    `select p.id_personal as id, p.id_auth, p.foto_url from public.personal p join public.zona_empresa z using (id_zona_empresa)
      where z.id_empresa = any($1::uuid[])`, [companies])).rows;
  for (const s of staff) {
    run.registry.addRow('public.personal', s.id);
    if (s.id_auth) run.registry.addAuthUser(s.id_auth);
    if (s.foto_url) run.registry.addFile('perfiles', s.foto_url);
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

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const email = (kind: string) => `${kind}.${randomUUID().slice(0, 8)}.${run.runId}@pruebas.poppins.invalid`.toLowerCase();

interface AuditRow { accion: string; entidad_afectada: string; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null }
async function auditBy(adminId: string): Promise<AuditRow[]> {
  return (await run.pool.query<AuditRow>(
    `select accion, entidad_afectada, valor_anterior, valor_nuevo, motivo from public.bitacora_auditoria
      where id_administrador = $1 order by fecha_creacion, accion`, [adminId])).rows;
}

describe('BACKEND-3 · G5 personal', () => {
  it('PR-145-001 · PB-41 · alta y edición de personal desde el administrador: cuenta sin contraseña con correo para fijarla, creado_por_administrador, pendiente de verificación; zona de la empresa de :id; cambiar de empresa es 409; foto y documentos con motivo; bitácora sin datos sensibles [D-1, D-31, BACKEND-3 G5]', async () => {
    const operationsAdmin = await run.factory.admin('operaciones');
    const operations = await bearer(operationsAdmin);
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const [cleaning, ironing] = [await run.factory.category(), await run.factory.category()];
    const staffEmail = email('personal');
    const base = api(`/admin/empresas/${company.companyId}/personal`);
    const body = {
      nombres: 'Ana', apellidos: `[PRUEBA ${run.runId}] Gómez`, correo: staffEmail, versionPolitica: `prueba-${run.runId}`,
      idZona: company.zoneId, categorias: [cleaning], horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }],
    };

    // Solo superadmin y operaciones escriben; sin motivo o con contraseña es 400; la zona debe ser de la empresa de :id.
    for (const level of ['soporte', 'finanzas'] as const) {
      expect((await request(app).post(base).set(await bearer(await run.factory.admin(level))).send({ ...body, motivo: 'No debe poder' })).status, level).toBe(403);
    }
    expect((await request(app).post(base).set(operations).send(body)).status).toBe(400);
    expect((await request(app).post(base).set(operations).send({ ...body, contrasena: 'Ejemplo2026', motivo: 'Con contraseña' })).status).toBe(400);
    const foreignZone = await request(app).post(base).set(operations).send({ ...body, idZona: other.zoneId, motivo: 'Zona de otra empresa' });
    expect(foreignZone.status).toBe(400);
    expect(foreignZone.body.error.codigo).toBe('invalid_zone');
    expect((await run.pool.query('select 1 from public.personal where correo = $1', [staffEmail])).rowCount).toBe(0);
    expect((await request(app).post(api(`/admin/empresas/${randomUUID()}/personal`)).set(operations).send({ ...body, motivo: 'Empresa inexistente' })).status).toBe(404);

    const created = await request(app).post(base).set(operations).send({ ...body, motivo: 'Alta pedida por la empresa' });
    expect(created.status).toBe(201);
    const staffId: string = created.body.idPersonal;
    expect(created.body).toMatchObject({
      correo: staffEmail, zona: { idZona: company.zoneId }, estadoCuenta: 'activa', estadoVerificacion: 'pendiente', asignable: false,
      categorias: [cleaning], horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }], verificaciones: [], correoEnviado: true,
    });
    const row = (await run.pool.query<{ id_auth: string; creado_por_administrador: string }>(
      'select id_auth, creado_por_administrador from public.personal where id_personal = $1', [staffId])).rows[0]!;
    expect(row.creado_por_administrador).toBe(operationsAdmin.profileId);
    expect((await run.pool.query('select canal from interno.consentimiento where id_auth = $1', [row.id_auth])).rows).toEqual([{ canal: 'alta_por_administrador' }]);

    // Lecturas: view_accounts (adenda de G8): soporte lee; finanzas ya no.
    const supportReader = await bearer(await run.factory.admin('soporte'));
    expect((await request(app).get(api(`/admin/personal/${staffId}`)).set(supportReader)).body.idPersonal).toBe(staffId);
    expect((await request(app).get(base).set(supportReader)).body.map((s: { idPersonal: string }) => s.idPersonal)).toContain(staffId);
    const finance = await bearer(await run.factory.admin('finanzas'));
    expect((await request(app).get(api(`/admin/personal/${staffId}`)).set(finance)).status).toBe(403);
    expect((await request(app).get(base).set(finance)).status).toBe(403);

    // Edición: datos, disponibilidad, categorías, horario y otra zona de la misma empresa.
    const secondZone = (await run.pool.query<{ id: string }>(
      "insert into public.zona_empresa (id_empresa, zona, provincia) values ($1, 'Naco', 'Distrito Nacional') returning id_zona_empresa as id", [company.companyId])).rows[0]!.id;
    run.registry.addRow('public.zona_empresa', secondZone);
    const staffPath = api(`/admin/personal/${staffId}`);
    const edited = await request(app).patch(staffPath).set(operations).send({
      nombres: 'Ana María', idZona: secondZone, estadoDisponibilidad: 'vacaciones', categorias: [ironing, cleaning],
      horarios: [{ dia: 2, horaInicio: '09:00', horaFin: '13:00' }], motivo: 'Cambios avisados por la empresa',
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ nombres: 'Ana María', zona: { idZona: secondZone }, estadoDisponibilidad: 'vacaciones', horarios: [{ dia: 2, horaInicio: '09:00', horaFin: '13:00' }] });
    expect([...edited.body.categorias].sort()).toEqual([cleaning, ironing].sort());

    // No se cambia de empresa: una zona de otra es 409 con mensaje claro; una zona inexistente, 400.
    const moved = await request(app).patch(staffPath).set(operations).send({ idZona: other.zoneId, motivo: 'Pasa a otra empresa' });
    expect(moved.status).toBe(409);
    expect(moved.body.error).toMatchObject({ codigo: 'staff_company_change', mensaje: expect.stringContaining('de baja') });
    expect((await request(app).patch(staffPath).set(operations).send({ idZona: randomUUID(), motivo: 'Zona inexistente' })).status).toBe(400);
    expect((await request(app).patch(staffPath).set(operations).send({ idEmpresa: other.companyId, motivo: 'Campo no previsto' })).status).toBe(400);
    expect((await request(app).patch(api(`/admin/personal/${randomUUID()}`)).set(operations).send({ nombres: 'Nadie', motivo: 'Personal inexistente' })).status).toBe(404);

    // Foto y documentos, con el motivo como campo de texto del multipart.
    expect((await request(app).put(`${staffPath}/foto`).set(operations).attach('foto', await pngImage(), 'foto.png')).status).toBe(400);
    const photo = await request(app).put(`${staffPath}/foto`).set(operations).field('motivo', 'Foto enviada por la empresa').attach('foto', await pngImage(), 'foto.png');
    expect(photo.status).toBe(200);
    expect(photo.body.fotoUrl).not.toBeNull();
    const documents = await request(app).post(`${staffPath}/documentos`).set(operations).field('motivo', 'Documentos entregados en la oficina')
      .attach('cedula', minimalPdf(), 'cedula.pdf').attach('antecedentes_penales', minimalPdf(), 'antecedentes.pdf');
    expect(documents.status).toBe(201);
    expect(documents.body.estadoVerificacion).toBe('pendiente');
    expect(documents.body.verificaciones).toHaveLength(1);
    expect([...documents.body.verificaciones[0].documentos].sort()).toEqual(['antecedentes_penales', 'cedula']);
    expect((await run.pool.query("select tipo_evento from interno.outbox where agregado = 'personal' and id_agregado = $1", [staffId])).rows)
      .toEqual([{ tipo_evento: 'verificacion_pendiente' }]);

    const audit = await auditBy(operationsAdmin.profileId);
    expect(audit.map((a) => [a.accion, a.entidad_afectada, a.motivo])).toEqual([
      ['crear_cuenta', 'personal', 'Alta pedida por la empresa'],
      ['editar_personal', 'personal', 'Cambios avisados por la empresa'],
      ['cambiar_foto_personal', 'personal', 'Foto enviada por la empresa'],
      ['subir_documentos_personal', 'personal', 'Documentos entregados en la oficina'],
    ]);
    expect(audit[0]!.valor_nuevo).toBe(JSON.stringify({ nombres: 'Ana', apellidos: body.apellidos, correo: staffEmail, idEmpresa: company.companyId, idZona: company.zoneId }));
    expect(audit[1]).toMatchObject({
      valor_anterior: JSON.stringify({
        nombres: 'Ana', idZona: company.zoneId, estadoDisponibilidad: 'disponible', categorias: [cleaning], horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }],
      }),
      valor_nuevo: JSON.stringify({
        nombres: 'Ana María', idZona: secondZone, estadoDisponibilidad: 'vacaciones', categorias: [cleaning, ironing].sort(), horarios: [{ dia: 2, horaInicio: '09:00', horaFin: '13:00' }],
      }),
    });
    expect(audit[3]!.valor_nuevo).toBe(JSON.stringify({ documentos: ['antecedentes_penales', 'cedula'] }));
    // Nada sensible: ni rutas de archivos, ni valores cifrados, ni contraseñas.
    for (const a of audit) expect(`${a.valor_anterior ?? ''}${a.valor_nuevo ?? ''}`).not.toMatch(/empresas\/|v1:|contrasena|password/i);
  }, 120_000);
});
