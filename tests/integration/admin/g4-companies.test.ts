import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { createServiceClient } from '../../../src/infrastructure/adapters/supabase/client.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { numericToCents } from '../../../src/infrastructure/db/money-pg.js';
import { DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/company-verifications.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { jpegWithExif, minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * BACKEND-3 G4 contra la base local: alta asistida de empresa (PB-38), precio congelado (PB-39) y zonas, cupos y
 * responsables desde el administrador con las reglas de la empresa (PB-40).
 */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const email = (kind: string) => `${kind}.${randomUUID().slice(0, 8)}.${run.runId}@pruebas.poppins.invalid`.toLowerCase();
/** RNC de 11 dígitos al azar (el de la empresa es único en toda la base). */
const rnc = () => String(randomInt(10_000_000_000, 99_999_999_999));

interface AuditRow { accion: string; entidad_afectada: string; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null }
async function auditBy(adminId: string): Promise<AuditRow[]> {
  return (await run.pool.query<AuditRow>(
    `select accion, entidad_afectada, valor_anterior, valor_nuevo, motivo from public.bitacora_auditoria
      where id_administrador = $1 order by fecha_creacion, accion`, [adminId])).rows;
}

/** ¿Hay una credencial de Auth con ese correo? */
async function authUserExists(address: string): Promise<boolean> {
  const admin = createServiceClient({ url: run.config.supabase.url, serviceRoleKey: run.config.supabase.serviceRoleKey }).auth.admin;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    if (data.users.some((u) => u.email === address)) return true;
    if (data.users.length < 1000) return false;
  }
}

/** Sector del catálogo marcado de la corrida (el catálogo es global). */
async function sector(name: string): Promise<string> {
  const id = (await run.pool.query<{ id_sector: string }>(
    "insert into public.sector (nombre, provincia) values ($1, 'Distrito Nacional') returning id_sector", [`${name} ${run.runId}`])).rows[0]!.id_sector;
  run.registry.addRow('public.sector', id);
  return id;
}

/** Anota lo que creó la API para una empresa: empresa, zonas, responsables y su credencial. */
async function trackCompany(companyId: string): Promise<void> {
  run.registry.addRow('public.empresa', companyId);
  for (const z of (await run.pool.query<{ id: string }>('select id_zona_empresa as id from public.zona_empresa where id_empresa = $1', [companyId])).rows) {
    run.registry.addRow('public.zona_empresa', z.id);
  }
  for (const m of (await run.pool.query<{ id: string; id_auth: string }>('select id_responsable as id, id_auth from public.responsable_empresa where id_empresa = $1', [companyId])).rows) {
    run.registry.addRow('public.responsable_empresa', m.id);
    run.registry.addAuthUser(m.id_auth);
  }
}

/** Anota la verificación, sus archivos y los eventos de la outbox de la empresa. */
async function trackVerification(companyId: string): Promise<void> {
  const cipher = new FieldCipher(run.config.encryptionKey);
  for (const v of (await run.pool.query<{ id: string }>('select id_verificacion_empresa as id from public.verificacion_empresa where id_empresa = $1', [companyId])).rows) {
    run.registry.addRow('public.verificacion_empresa', v.id);
    const docs = await run.pool.query<{ archivo_url: string }>('select archivo_url from public.documento_verificacion_empresa where id_verificacion_empresa = $1', [v.id]);
    for (const d of docs.rows) run.registry.addFile('documentos-verificacion', cipher.decrypt(d.archivo_url, DOCUMENT_PATH_CONTEXT));
  }
  for (const row of (await run.pool.query<{ id: string }>("select id from interno.outbox where agregado = 'empresa' and id_agregado = $1", [companyId])).rows) {
    run.registry.addRow('interno.outbox', row.id);
  }
}

describe('BACKEND-3 · G4 empresas y responsables', () => {
  it('PR-144-001 · PB-38 · alta asistida de empresa: pendiente, zonas por idSector, responsable invitado sin contraseña con correo para fijarla; documentos subidos después abren la verificación; razón social, RNC y cuenta bancaria cifrada con bitácora resaltada [D-1, DEC-11, BACKEND-3 G4.1 a G4.4]', async () => {
    const operationsAdmin = await run.factory.admin('operaciones');
    const operations = await bearer(operationsAdmin);
    const [naco, piantini] = [await sector('Naco G4'), await sector('Piantini G4')];
    const managerEmail = email('responsable');
    const body = {
      razonSocial: `[PRUEBA ${run.runId}] Limpieza Asistida SRL`, nombreComercial: `[PRUEBA ${run.runId}] Limpieza Asistida`, rnc: rnc(),
      correoEmpresarial: email('empresa'), telefonoContacto: '809-555-0110', direccionFiscal: 'Calle de Prueba 4', idSectores: [naco, piantini],
      responsable: { nombres: 'Luis', apellidos: `[PRUEBA ${run.runId}] Pérez`, correo: managerEmail, telefono: '809-555-0111', versionPolitica: `prueba-${run.runId}` },
    };

    expect((await request(app).post(api('/admin/empresas')).set(await bearer(await run.factory.admin('soporte'))).send({ ...body, motivo: 'No debe poder' })).status).toBe(403);
    expect((await request(app).post(api('/admin/empresas')).set(operations).send(body)).status).toBe(400);
    const unknownSector = await request(app).post(api('/admin/empresas')).set(operations).send({ ...body, idSectores: [randomUUID()], motivo: 'Sector inexistente' });
    expect(unknownSector.status).toBe(404);

    const created = await request(app).post(api('/admin/empresas')).set(operations).send({ ...body, motivo: 'Alta pedida por la empresa en la oficina' });
    expect(created.status).toBe(201);
    const companyId: string = created.body.empresa.idEmpresa;
    const managerId: string = created.body.idResponsable;
    await trackCompany(companyId);
    expect(created.body).toMatchObject({
      empresa: { razonSocial: body.razonSocial, rnc: body.rnc, estado: 'pendiente', telefonoContacto: '809-555-0110', numeroCuentaEnmascarado: null },
      correoEnviado: true,
    });
    const zones = (await run.pool.query<{ zona: string; id_sector: string }>('select zona, id_sector from public.zona_empresa where id_empresa = $1 order by zona', [companyId])).rows;
    expect(zones).toEqual([{ zona: `Naco G4 ${run.runId}`, id_sector: naco }, { zona: `Piantini G4 ${run.runId}`, id_sector: piantini }]);
    const manager = (await run.pool.query<{ id_auth: string; estado_cuenta: string; creado_por_administrador: string; telefono: string }>(
      'select id_auth, estado_cuenta, creado_por_administrador, telefono from public.responsable_empresa where id_responsable = $1', [managerId])).rows[0]!;
    expect(manager).toMatchObject({ estado_cuenta: 'invitado', creado_por_administrador: operationsAdmin.profileId, telefono: '809-555-0111' });
    expect((await run.pool.query('select canal from interno.consentimiento where id_auth = $1', [manager.id_auth])).rows).toEqual([{ canal: 'alta_por_administrador' }]);
    // Como en el registro público queda pendiente; sin documentos todavía no hay verificación abierta.
    expect((await run.pool.query('select 1 from public.verificacion_empresa where id_empresa = $1', [companyId])).rowCount).toBe(0);

    // El mismo RNC otra vez: 409 y no queda credencial huérfana del responsable nuevo.
    const otherManager = email('responsable');
    const duplicated = await request(app).post(api('/admin/empresas')).set(operations)
      .send({ ...body, correoEmpresarial: email('empresa'), responsable: { ...body.responsable, correo: otherManager }, motivo: 'Alta repetida por error' });
    expect(duplicated.status).toBe(409);
    expect(duplicated.body.error.codigo).toBe('duplicate_company');
    expect((await run.pool.query('select 1 from public.responsable_empresa where correo = $1', [otherManager])).rowCount).toBe(0);
    expect(await authUserExists(otherManager)).toBe(false);

    // Los tres documentos a nombre de la empresa (multipart con el motivo como campo de texto).
    const docsPath = api(`/admin/empresas/${companyId}/verificacion/documentos`);
    const upload = async (motivo?: string) => {
      const r = request(app).post(docsPath).set(operations);
      if (motivo !== undefined) void r.field('motivo', motivo);
      return r.attach('rnc', minimalPdf(), 'rnc.pdf').attach('poliza', await pngImage(), 'poliza.png').attach('representante_legal', await jpegWithExif(), 'rep.jpg');
    };
    expect((await upload()).status).toBe(400);
    const uploaded = await upload('Documentos entregados en la oficina');
    expect(uploaded.status).toBe(201);
    await trackVerification(companyId);
    expect(uploaded.body.estado).toBe('pendiente');
    expect(uploaded.body.historial).toHaveLength(1);
    expect([...uploaded.body.historial[0].documentos].sort()).toEqual(['poliza', 'representante_legal', 'rnc']);
    expect((await run.pool.query("select tipo_evento from interno.outbox where agregado = 'empresa' and id_agregado = $1", [companyId])).rows)
      .toEqual([{ tipo_evento: 'verificacion_pendiente' }]);

    // Todos los datos, también razón social y RNC; la cuenta se escribe completa y se guarda cifrada (DEC-11).
    const newRnc = rnc();
    const patched = await request(app).patch(api(`/admin/empresas/${companyId}`)).set(operations)
      .send({ razonSocial: `${body.razonSocial} II`, rnc: newRnc, nombreComercial: `${body.nombreComercial} II`, banco: 'Banco de Prueba', numeroCuenta: '000-123456789', motivo: 'Corrección según la constancia de la DGII' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ razonSocial: `${body.razonSocial} II`, rnc: newRnc, banco: 'Banco de Prueba', numeroCuentaEnmascarado: '•••• 6789' });
    const stored = (await run.pool.query<{ numero_cuenta: string }>('select numero_cuenta from public.empresa where id_empresa = $1', [companyId])).rows[0]!;
    expect(stored.numero_cuenta.startsWith('v1:')).toBe(true);
    expect((await request(app).patch(api(`/admin/empresas/${randomUUID()}`)).set(operations).send({ banco: 'Nadie', motivo: 'Empresa inexistente' })).status).toBe(404);

    const logo = await request(app).put(api(`/admin/empresas/${companyId}/logo`)).set(operations).field('motivo', 'Logo enviado por la empresa').attach('logo', await pngImage(), 'logo.png');
    expect(logo.status).toBe(200);
    expect(logo.body.logoUrl).not.toBeNull();
    const logoPath = (await run.pool.query<{ logo_url: string }>('select logo_url from public.empresa where id_empresa = $1', [companyId])).rows[0]!.logo_url;
    run.registry.addFile('perfiles', logoPath);

    const audit = await auditBy(operationsAdmin.profileId);
    expect(audit.map((a) => [a.accion, a.entidad_afectada, a.motivo])).toEqual([
      ['crear_cuenta', 'responsable_empresa', 'Alta pedida por la empresa en la oficina'],
      ['crear_empresa', 'empresa', 'Alta pedida por la empresa en la oficina'],
      ['subir_documentos_empresa', 'empresa', 'Documentos entregados en la oficina'],
      ['editar_datos_legales_empresa', 'empresa', 'Corrección según la constancia de la DGII'],
      ['editar_empresa', 'empresa', 'Corrección según la constancia de la DGII'],
      ['cambiar_logo_empresa', 'empresa', 'Logo enviado por la empresa'],
    ]);
    expect(audit[1]!.valor_nuevo).toBe(JSON.stringify({
      razonSocial: body.razonSocial, rnc: body.rnc, nombreComercial: body.nombreComercial, correoEmpresarial: body.correoEmpresarial,
      telefonoContacto: '809-555-0110', direccionFiscal: 'Calle de Prueba 4', idSectores: [naco, piantini],
    }));
    expect(audit[3]).toMatchObject({
      valor_anterior: JSON.stringify({ razonSocial: body.razonSocial, rnc: body.rnc }),
      valor_nuevo: JSON.stringify({ razonSocial: `${body.razonSocial} II`, rnc: newRnc }),
    });
    // La cuenta bancaria nunca va a la bitácora: solo consta que hay una.
    expect(audit[4]).toMatchObject({
      valor_anterior: JSON.stringify({ nombreComercial: body.nombreComercial, banco: null, numeroCuenta: null }),
      valor_nuevo: JSON.stringify({ nombreComercial: `${body.nombreComercial} II`, banco: 'Banco de Prueba', numeroCuenta: '[cifrado]' }),
    });
  }, 120_000);

  it('PR-144-002 · PB-39 · cambiar el precio de un servicio desde el administrador no cambia el total de una reserva existente (precio congelado); soporte lo ve pero no lo cambia [RN-07, BACKEND-3 G4.6]', async () => {
    const operationsAdmin = await run.factory.admin('operaciones');
    const operations = await bearer(operationsAdmin);
    const support = await bearer(await run.factory.admin('soporte'));
    const company = await run.factory.certifiedCompany();
    const categoryId = await run.factory.category();
    await run.factory.offerService(company, categoryId, 150_000);
    const booking = await run.factory.booking('confirmada', { company, priceCents: 150_000 });
    const path = api(`/admin/empresas/${company.companyId}/servicios/${categoryId}`);

    expect((await request(app).put(path).set(support).send({ precioCentavos: 260_000, motivo: 'No debe poder' })).status).toBe(403);
    const changed = await request(app).put(path).set(operations).send({ precioCentavos: 260_000, descripcion: 'Incluye cocina', motivo: 'Nuevo precio acordado con la empresa' });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ idCategoria: categoryId, precioCentavos: 260_000, duracionMinutos: 120, descripcion: 'Incluye cocina' });

    const listed = await request(app).get(api(`/admin/empresas/${company.companyId}/servicios`)).set(support);
    expect(listed.status).toBe(200);
    expect(listed.body.find((s: { idCategoria: string }) => s.idCategoria === categoryId).precioCentavos).toBe(260_000);

    const frozen = (await run.pool.query<{ precio_categoria: string; precio_total: string }>(
      'select precio_categoria, precio_total from public.reserva where id_reserva = $1', [booking.bookingId])).rows[0]!;
    expect([numericToCents(frozen.precio_categoria), numericToCents(frozen.precio_total)]).toEqual([150_000, 150_000]);

    expect((await request(app).put(api(`/admin/empresas/${randomUUID()}/servicios/${categoryId}`)).set(operations).send({ precioCentavos: 1, motivo: 'Empresa inexistente' })).status).toBe(404);
    expect(await auditBy(operationsAdmin.profileId)).toEqual([{
      accion: 'editar_servicio_empresa', entidad_afectada: 'servicio_empresa', motivo: 'Nuevo precio acordado con la empresa',
      valor_anterior: JSON.stringify({ precioCentavos: 150_000, duracionMinutos: 120, descripcion: null, activo: true }),
      valor_nuevo: JSON.stringify({ precioCentavos: 260_000, duracionMinutos: 120, descripcion: 'Incluye cocina', activo: true }),
    }]);
  }, 120_000);

  it('PR-144-003 · PB-40 · zonas, cupos y responsables desde el administrador con las mismas reglas que la empresa: 409 de zona con personal, franja repetida y cupo con reservas, advertencia de capacidad; invitación sin contraseña y edición del responsable; lo de otra empresa es 404 [D-1, DEC-16, BACKEND-3 G4.5, G4.7, G4.8]', async () => {
    const operationsAdmin = await run.factory.admin('operaciones');
    const operations = await bearer(operationsAdmin);
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    await run.factory.verifiedStaff(company);
    const base = api(`/admin/empresas/${company.companyId}`);

    // Zonas.
    const sectorId = await sector('Gazcue G4');
    const zone = await request(app).post(`${base}/zonas`).set(operations).send({ idSector: sectorId, motivo: 'La empresa amplía su cobertura' });
    expect(zone.status).toBe(201);
    run.registry.addRow('public.zona_empresa', zone.body.idZona);
    expect(zone.body).toMatchObject({ zona: `Gazcue G4 ${run.runId}`, provincia: 'Distrito Nacional', idSector: sectorId, personal: 0 });
    const renamed = await request(app).patch(`${base}/zonas/${zone.body.idZona}`).set(operations).send({ zona: 'Gazcue Norte', motivo: 'Corrección pedida por la empresa' });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ zona: 'Gazcue Norte', idSector: null });
    const withStaff = await request(app).delete(`${base}/zonas/${company.zoneId}`).set(operations).send({ motivo: 'Intento con personal' });
    expect(withStaff.status).toBe(409);
    expect(withStaff.body.error.codigo).toBe('zone_has_staff');
    expect((await request(app).delete(`${base}/zonas/${other.zoneId}`).set(operations).send({ motivo: 'Zona de otra empresa' })).status).toBe(404);
    expect((await request(app).delete(`${base}/zonas/${zone.body.idZona}`).set(operations).send({ motivo: 'Ya no cubre la zona' })).status).toBe(204);

    // Cupos: el personal no tiene horario, así que la capacidad supera al asignable y se avisa (DEC-16).
    const startsAt = new Date(Date.now() + 9 * 86_400_000);
    startsAt.setUTCHours(13, 0, 0, 0);
    const slotBody = { inicio: startsAt.toISOString(), fin: new Date(startsAt.getTime() + 3 * 3_600_000).toISOString(), capacidad: 2 };
    const slot = await request(app).post(`${base}/cupos`).set(operations).send({ ...slotBody, motivo: 'Cupo pedido por la empresa' });
    expect(slot.status).toBe(201);
    run.registry.addRow('public.cupo', slot.body.idCupo);
    expect(slot.body).toMatchObject({ capacidad: 2, ocupados: 0, advertencia: expect.any(String) });
    const repeated = await request(app).post(`${base}/cupos`).set(operations).send({ ...slotBody, motivo: 'Cupo repetido' });
    expect(repeated.status).toBe(409);
    expect(repeated.body.error.codigo).toBe('duplicate_slot');
    expect((await request(app).patch(`${base}/cupos/${slot.body.idCupo}`).set(operations).send({ capacidad: 3, motivo: 'La empresa sumó personal' })).body.capacidad).toBe(3);
    const booked = await run.factory.booking('agendada', { company });
    const hasBookings = await request(app).delete(`${base}/cupos/${booked.slotId}`).set(operations).send({ motivo: 'Intento con reservas' });
    expect(hasBookings.status).toBe(409);
    expect(hasBookings.body.error.codigo).toBe('slot_has_bookings');
    const listed = await request(app).get(`${base}/cupos`).set(await bearer(await run.factory.admin('finanzas')));
    expect(listed.status).toBe(200);
    expect(listed.body.elementos.map((s: { idCupo: string }) => s.idCupo)).toEqual(expect.arrayContaining([slot.body.idCupo, booked.slotId]));
    expect((await request(app).delete(`${base}/cupos/${slot.body.idCupo}`).set(operations).send({ motivo: 'Cupo abierto por error' })).status).toBe(204);

    // Responsables: invitación sin contraseña (D-1) y edición de nombres y teléfono.
    const managerEmail = email('responsable');
    const invited = await request(app).post(`${base}/responsables`).set(operations)
      .send({ nombres: 'Marta', apellidos: `[PRUEBA ${run.runId}] Díaz`, correo: managerEmail, versionPolitica: `prueba-${run.runId}`, motivo: 'Nueva encargada de la empresa' });
    expect(invited.status).toBe(201);
    const managerId: string = invited.body.idResponsable;
    const managerAuth = (await run.pool.query<{ id_auth: string }>('select id_auth from public.responsable_empresa where id_responsable = $1', [managerId])).rows[0]!.id_auth;
    run.registry.addRow('public.responsable_empresa', managerId);
    run.registry.addAuthUser(managerAuth);
    expect(invited.body).toMatchObject({ correo: managerEmail, estado: 'invitado', correoEnviado: true });
    const team = await request(app).get(`${base}/responsables`).set(operations);
    expect(team.body.map((m: { idResponsable: string }) => m.idResponsable).sort()).toEqual([company.manager.profileId, managerId].sort());
    expect((await request(app).post(`${base}/responsables`).set(operations).send({ nombres: 'X', apellidos: 'Y', correo: email('x'), versionPolitica: '1', contrasena: 'Ejemplo2026', motivo: 'Con contraseña' })).status).toBe(400);

    const edited = await request(app).patch(api(`/admin/responsables/${managerId}`)).set(operations).send({ nombres: 'Marta Elena', telefono: '809-555-0144', motivo: 'Datos corregidos por la empresa' });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ rol: 'responsable', nombres: 'Marta Elena', telefono: '809-555-0144' });
    expect((await request(app).patch(api(`/admin/responsables/${randomUUID()}`)).set(operations).send({ nombres: 'Nadie', motivo: 'Responsable inexistente' })).status).toBe(404);

    expect((await auditBy(operationsAdmin.profileId)).map((a) => [a.accion, a.entidad_afectada])).toEqual([
      ['crear_zona_empresa', 'zona_empresa'],
      ['editar_zona_empresa', 'zona_empresa'],
      ['eliminar_zona_empresa', 'zona_empresa'],
      ['crear_cupo', 'cupo'],
      ['editar_cupo', 'cupo'],
      ['eliminar_cupo', 'cupo'],
      ['crear_cuenta', 'responsable_empresa'],
      ['editar_perfil', 'responsable_empresa'],
    ]);
  }, 120_000);
});
