import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/company-verifications.pg.js';
import { STAFF_DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/staff-verifications.pg.js';
import { ADMIN_CAPABILITIES } from '../../../src/domain/identity/authorization.js';
import { ADMIN_LEVELS } from '../../../src/domain/identity/roles.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** B3 (ORDEN-CC-BACKEND-2): permisos por nivel, capacidades en GET /yo, filtros, búsqueda y orden de las listas del administrador. */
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
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const ids = (body: { elementos: Record<string, unknown>[] }, key: string) => body.elementos.map((e) => e[key]);

describe('B3 · permisos y capacidades', () => {
  it('PR-133-001 · PB-09 · finanzas y soporte ven las empresas (200) pero no certifican (403); soporte y finanzas no cancelan reservas (403) y operaciones sí [DEC-09, §6.4]', async () => {
    const company = await run.factory.certifiedCompany();
    const booking = await run.factory.booking('confirmada');
    const operations = await run.factory.admin('operaciones');
    for (const level of ['finanzas', 'soporte'] as const) {
      const h = await bearer(await run.factory.admin(level));
      expect((await request(app).get(api('/admin/empresas')).set(h)).status, `${level} lista`).toBe(200);
      expect((await request(app).get(api(`/admin/empresas/${company.companyId}`)).set(h)).status, `${level} detalle`).toBe(200);
      expect((await request(app).post(api(`/admin/empresas/${company.companyId}/certificar`)).set(h)).status, `${level} certificar`).toBe(403);
      expect((await request(app).post(api(`/admin/empresas/${company.companyId}/suspender`)).set(h).send({ motivo: 'No debe poder' })).status, `${level} suspender`).toBe(403);
      expect((await request(app).post(api(`/admin/reservas/${booking.bookingId}/cancelar`)).set(h).send({ motivo: 'No debe poder' })).status, `${level} cancelar`).toBe(403);
    }
    const cancelled = await request(app).post(api(`/admin/reservas/${booking.bookingId}/cancelar`)).set(await bearer(operations)).send({ motivo: 'La empresa no llegó' });
    expect(cancelled.status).toBe(200);
  }, 180_000);

  it('PR-133-002 · PB-10 · GET /yo de cada nivel devuelve exactamente sus capacidades; un hogar no recibe el campo [BE-011]', async () => {
    for (const level of ADMIN_LEVELS) {
      const me = await request(app).get(api('/yo')).set(await bearer(await run.factory.admin(level)));
      expect(me.status).toBe(200);
      const expected = (Object.keys(ADMIN_CAPABILITIES) as (keyof typeof ADMIN_CAPABILITIES)[])
        .filter((c) => (ADMIN_CAPABILITIES[c] as readonly string[]).includes(level)).sort();
      expect([...me.body.capacidades].sort(), level).toEqual(expected);
    }
    const household = await request(app).get(api('/yo')).set(await bearer(await run.factory.household()));
    expect(household.body).not.toHaveProperty('capacidades');
  }, 180_000);
});

describe('B3 · filtros, búsqueda y orden (Anexo C)', () => {
  it('PR-121-013 · BE-002 · totalPersonal: GET /admin/empresas trae el conteo de personal excluyendo anonimizados; una empresa con 0 personal, otra con 2+ y una con personal anonimizado [BE-002]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const companyWithStaff = await run.factory.certifiedCompany({ zone: 'Zona A' });
    const companyWithoutStaff = await run.factory.certifiedCompany({ zone: 'Zona B' });

    // Agregar 2 personas de personal a la empresa con staff
    await run.factory.verifiedStaff(companyWithStaff);
    await run.factory.verifiedStaff(companyWithStaff);

    // Agregar personal anonimizado (correo como 'eliminado+...@poppins.invalid')
    await run.factory.insertAnonimizedStaff(companyWithStaff);

    // Verificar el listado de empresas
    const res = await request(app).get(api('/admin/empresas')).set(superadmin).query({ limite: 50 });
    expect(res.status).toBe(200);

    // Buscar las empresas por ID
    const companyA = res.body.elementos.find((e: { idEmpresa: string }) => e.idEmpresa === companyWithStaff.companyId);
    const companyB = res.body.elementos.find((e: { idEmpresa: string }) => e.idEmpresa === companyWithoutStaff.companyId);

    // La empresa con staff tiene 2 personas (el anonimizado no cuenta)
    expect(companyA.totalPersonal).toBe(2);
    expect(companyA.totalPersonal).toBeGreaterThanOrEqual(2);

    // La empresa sin staff tiene 0
    expect(companyB.totalPersonal).toBe(0);
    expect(companyB.totalPersonal).toBeGreaterThanOrEqual(0);
  }, 180_000);

  it('PR-126-002 · tasaComision: GET /admin/empresas trae la tasa propia de la empresa (null sin ella), igual que el detalle [BE-018]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const withRate = await run.factory.certifiedCompany();
    const withoutRate = await run.factory.certifiedCompany();
    await run.pool.query('update public.empresa set tasa_comision = 12.50 where id_empresa = $1', [withRate.companyId]);

    const list = await request(app).get(api('/admin/empresas')).set(superadmin).query({ limite: 50 });
    expect(list.status).toBe(200);

    for (const [companyId, rate] of [[withRate.companyId, 12.5], [withoutRate.companyId, null]] as const) {
      const item = list.body.elementos.find((e: { idEmpresa: string }) => e.idEmpresa === companyId);
      expect(item.tasaComision).toBe(rate);
      const detail = await request(app).get(api(`/admin/empresas/${companyId}`)).set(superadmin);
      expect(detail.body.tasaComision).toBe(rate);
    }
  }, 180_000);

  it('PR-133-003 · PB-11 · cuentas y empresas: dos filtros más orden devuelven las filas y el total exactos; un filtro u orden fuera de la lista es 400 [BE-002]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const a = await run.factory.certifiedCompany({ zone: 'Zona A' });
    const b = await run.factory.certifiedCompany({ zone: 'Zona B' });
    await run.factory.verifiedStaff(a);

    // Cuentas: la empresa A tiene un responsable y un personal; con el rol se queda solo el responsable.
    const bothOfA = await request(app).get(api('/admin/cuentas')).set(superadmin).query({ idEmpresa: a.companyId, orden: 'nombre', direccion: 'asc' });
    expect(bothOfA.status).toBe(200);
    expect(bothOfA.body.total).toBe(2);
    const managerOnly = await request(app).get(api('/admin/cuentas')).set(superadmin).query({ idEmpresa: a.companyId, rol: 'responsable' });
    expect(ids(managerOnly.body, 'id')).toEqual([a.manager.profileId]);
    expect(managerOnly.body.total).toBe(1);
    const level = await request(app).get(api('/admin/cuentas')).set(superadmin).query({ rol: 'administrador', nivel: 'superadmin', limite: 50 });
    expect(level.status).toBe(200);
    expect(level.body.elementos.every((e: { nivel: string }) => e.nivel === 'superadmin')).toBe(true);
    const future = await request(app).get(api('/admin/cuentas')).set(superadmin).query({ idEmpresa: a.companyId, desde: new Date(Date.now() + 86_400_000).toISOString() });
    expect(future.body.total).toBe(0);

    // Empresas: las dos de la corrida por texto (la marca va en el nombre comercial), ordenadas por nombre en los dos sentidos.
    const mark = run.factory.mark;
    const asc = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q: mark, orden: 'nombreComercial', direccion: 'asc', limite: 50 });
    const desc = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q: mark, orden: 'nombreComercial', direccion: 'desc', limite: 50 });
    expect(asc.status).toBe(200);
    expect(ids(asc.body, 'idEmpresa')).toEqual(expect.arrayContaining([a.companyId, b.companyId]));
    expect(asc.body.total).toBeGreaterThanOrEqual(2);
    const unmatched = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q: `${mark}-no-existe` });
    expect(unmatched.body.total).toBe(0);
    expect(ids(desc.body, 'idEmpresa')).toEqual([...ids(asc.body, 'idEmpresa')].reverse());
    expect(asc.body.total).toBe(asc.body.elementos.length);
    const none = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q: mark, hasta: new Date(Date.now() - 365 * 86_400_000).toISOString() });
    expect(none.body.total).toBe(0);
    const byRating = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q: mark, orden: 'calificacion' });
    expect(byRating.status).toBe(200);

    for (const [path, query] of [
      ['/admin/cuentas', { orden: 'correo' }], ['/admin/cuentas', { nivel: 'dueno' }], ['/admin/cuentas', { direccion: 'arriba' }],
      ['/admin/empresas', { orden: 'rnc' }], ['/admin/empresas', { idEmpresa: a.companyId }], ['/admin/empresas', { q: '' }],
      ['/admin/empresas', { q: 'x'.repeat(101) }], ['/admin/empresas', { limite: 51 }],
    ] as const) {
      expect((await request(app).get(api(path)).set(superadmin).query(query)).status, `${path} ${JSON.stringify(query)}`).toBe(400);
    }
  }, 180_000);

  it('PR-133-004 · PB-11 · reservas, pagos y reseñas: filtros combinados y orden con filas y total exactos [BE-002]', async () => {
    const operations = await bearer(await run.factory.admin('operaciones'));
    const company = await run.factory.certifiedCompany();
    const cheap = await run.factory.booking('completada', { company, priceCents: 100_000 });
    const dear = await run.factory.booking('completada', { company, priceCents: 300_000 });
    const staffOfCheap = cheap.staffProfileId!;

    const byCompany = await request(app).get(api('/admin/reservas')).set(operations).query({ idEmpresa: company.companyId, orden: 'total', direccion: 'asc' });
    expect(ids(byCompany.body, 'idReserva')).toEqual([cheap.bookingId, dear.bookingId]);
    expect(byCompany.body.total).toBe(2);
    const byStaff = await request(app).get(api('/admin/reservas')).set(operations).query({ idEmpresa: company.companyId, idPersonal: staffOfCheap });
    expect(ids(byStaff.body, 'idReserva')).toEqual([cheap.bookingId]);
    expect(byStaff.body.total).toBe(1);
    const byHousehold = await request(app).get(api('/admin/reservas')).set(operations).query({ idUsuario: dear.householdProfileId, orden: 'fechaCreacion' });
    expect(ids(byHousehold.body, 'idReserva')).toEqual([dear.bookingId]);

    const settledPayments = await request(app).get(api('/admin/pagos')).set(operations)
      .query({ idEmpresa: company.companyId, estadoLiquidacion: 'por_liquidar', orden: 'monto', direccion: 'desc' });
    expect(settledPayments.status).toBe(200);
    expect(ids(settledPayments.body, 'idReserva')).toEqual([dear.bookingId, cheap.bookingId]);
    expect(settledPayments.body.total).toBe(2);
    const byCode = await request(app).get(api('/admin/pagos')).set(operations).query({ codigo: cheap.code.toLowerCase(), idEmpresa: company.companyId });
    expect(byCode.body.total).toBe(1);
    expect((await request(app).get(api('/admin/pagos')).set(operations).query({ idEmpresa: company.companyId, estadoLiquidacion: 'liquidada' })).body.total).toBe(0);

    const reviewA = await run.factory.review(cheap, 2, { comment: 'Regular' });
    await run.factory.review(dear, 5, { comment: 'Excelente' });
    const support = await bearer(await run.factory.admin('soporte'));
    const ratedTwo = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId, calificacion: 2 });
    expect(ids(ratedTwo.body, 'idResena')).toEqual([reviewA]);
    expect(ratedTwo.body.resumen).toEqual({ promedio: 2, total: 1 });
    const orderedByRating = await request(app).get(api('/admin/resenas')).set(support).query({ idEmpresa: company.companyId, orden: 'calificacion', direccion: 'desc' });
    expect(orderedByRating.body.elementos.map((e: { calificacion: number }) => e.calificacion)).toEqual([5, 2]);
    expect(orderedByRating.body.total).toBe(2);
    expect(orderedByRating.body.resumen).toEqual({ promedio: 3.5, total: 2 });

    for (const [path, query] of [
      ['/admin/reservas', { orden: 'estado' }], ['/admin/reservas', { idCategoria: 'no-es-uuid' }], ['/admin/reservas', { campo: 'x' }],
      ['/admin/pagos', { orden: 'comision' }], ['/admin/pagos', { estadoLiquidacion: 'pagada' }],
      ['/admin/resenas', { calificacion: 6 }], ['/admin/resenas', { orden: 'comentario' }],
    ] as const) {
      const auth = path === '/admin/resenas' ? support : operations;
      expect((await request(app).get(api(path)).set(auth).query(query)).status, `${path} ${JSON.stringify(query)}`).toBe(400);
    }
  }, 180_000);

  it('PR-133-005 · PB-11 · tickets, incidencias, verificaciones y bitácora: filtros y orden aceptados con resultados exactos; fuera de la lista, 400 [BE-002]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const company = await run.factory.certifiedCompany();
    const household = await run.factory.household();

    const fromHousehold = await request(app).post(api('/hogar/tickets')).set(await bearer(household)).send({ tipo: 'calidad', descripcion: 'Quedó sucio' });
    const fromCompany = await request(app).post(api('/empresa/tickets')).set(await bearer(company.manager)).send({ tipo: 'otro', descripcion: 'Una duda' });
    run.registry.addRow('public.ticket_soporte', fromHousehold.body.idTicket);
    run.registry.addRow('public.ticket_soporte', fromCompany.body.idTicket);

    const byCompany = await request(app).get(api('/admin/tickets')).set(superadmin).query({ idEmpresa: company.companyId, abiertoPor: 'empresa', tipo: 'otro' });
    expect(ids(byCompany.body, 'idTicket')).toEqual([fromCompany.body.idTicket]);
    expect(byCompany.body.total).toBe(1);
    const byCode = await request(app).get(api('/admin/tickets')).set(superadmin).query({ codigo: fromHousehold.body.codigo.toLowerCase(), abiertoPor: 'hogar' });
    expect(ids(byCode.body, 'idTicket')).toEqual([fromHousehold.body.idTicket]);
    const byPriority = await request(app).get(api('/admin/tickets')).set(superadmin)
      .query({ codigo: fromHousehold.body.codigo, orden: 'prioridad', direccion: 'desc', desde: new Date(Date.now() - 3_600_000).toISOString() });
    expect(byPriority.status).toBe(200);
    expect(byPriority.body.total).toBe(1);
    expect((await request(app).get(api('/admin/tickets')).set(superadmin).query({ idAdministrador: (await run.factory.admin('soporte')).profileId })).body.total).toBe(0);

    expect((await request(app).get(api('/admin/incidencias')).set(superadmin).query({ idEmpresa: company.companyId, tipo: 'otro', orden: 'fechaCreacion' })).body.total).toBe(0);
    const verifications = await request(app).get(api('/admin/verificaciones')).set(superadmin).query({ idEmpresa: company.companyId, q: 'zzz', orden: 'fechaEnvio', direccion: 'desc' });
    expect(verifications.status).toBe(200);
    expect(verifications.body.total).toBe(0);

    // Bitácora de un registro: crear una categoría y pedir su historial por entidad e id.
    const category = await request(app).post(api('/admin/categorias')).set(superadmin)
      .send({ nombre: `${run.factory.mark} Bitácora B3`, codigo: `t_b3_${run.runId}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(-40) });
    run.registry.addRow('public.categoria_servicio', category.body.idCategoria);
    await request(app).patch(api(`/admin/categorias/${category.body.idCategoria}`)).set(superadmin).send({ activa: false });
    const history = await request(app).get(api('/admin/bitacora')).set(superadmin)
      .query({ entidad: 'categoria_servicio', idEntidad: category.body.idCategoria, orden: 'fechaCreacion', direccion: 'asc' });
    expect(history.status).toBe(200);
    expect(history.body.elementos.map((e: { accion: string }) => e.accion)).toEqual(['crear_categoria', 'desactivar_categoria']);
    expect(history.body.total).toBe(2);
    expect((await request(app).get(api('/admin/bitacora')).set(superadmin).query({ idEntidad: 'x' })).status).toBe(400);

    for (const [path, query] of [
      ['/admin/tickets', { orden: 'estado' }], ['/admin/tickets', { abiertoPor: 'soporte' }], ['/admin/tickets', { tipo: 'queja' }],
      ['/admin/incidencias', { orden: 'tipo' }], ['/admin/incidencias', { tipo: 'robo' }],
      ['/admin/verificaciones', { orden: 'nombre' }], ['/admin/verificaciones', { idEmpresa: 'x' }],
      ['/admin/bitacora', { orden: 'accion' }],
    ] as const) {
      expect((await request(app).get(api(path)).set(superadmin).query(query)).status, `${path} ${JSON.stringify(query)}`).toBe(400);
    }
  }, 180_000);

  it('PR-133-006 · PB-12 · una búsqueda con %, _, comillas o una barra invertida se trata como texto: no devuelve todo ni rompe la consulta [D-2, RS-09]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    await run.factory.certifiedCompany();
    const everything = await request(app).get(api('/admin/empresas')).set(superadmin).query({ limite: 50 });
    expect(everything.body.total).toBeGreaterThan(0);
    for (const q of ['%', '_', '%_%', "'", "'; drop table empresa; --", "' or '1'='1", '\\', '\\%', 'a%b']) {
      const res = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q });
      expect(res.status, q).toBe(200);
      expect(res.body.total, q).toBe(0);
      const accounts = await request(app).get(api('/admin/cuentas')).set(superadmin).query({ q });
      expect(accounts.status, q).toBe(200);
      expect(accounts.body.total, q).toBe(0);
    }
    // La tabla sigue ahí y la búsqueda normal funciona.
    const normal = await request(app).get(api('/admin/empresas')).set(superadmin).query({ q: run.factory.mark.toUpperCase() });
    expect(normal.body.total).toBeGreaterThan(0);
  }, 180_000);
});

/** BE-003 · documentos de cada envío en GET /admin/verificaciones. */
describe('BE-003 · documentos de verificaciones', () => {
  it('PR-121-024 · listVerifications: una empresa envía 3 documentos y personal 2; cada fila trae exactamente sus tipos [BE-003]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const company = await run.factory.certifiedCompany();

    // Crear verificación de empresa con 3 documentos
    const companyVerificationId = (await run.pool.query<{ id: string }>(
      'insert into public.verificacion_empresa (id_empresa) values ($1) returning id_verificacion_empresa as id',
      [company.companyId])).rows[0]!.id;
    run.registry.addRow('public.verificacion_empresa', companyVerificationId);

    // Subir documentos al storage y encriptar las rutas
    // Tipos válidos: 'rnc', 'poliza', 'representante_legal' (de acuerdo al enum tipo_documento_verificacion)
    const doc1Path = `empresas/${company.companyId}/rnc-${randomUUID()}.pdf`;
    const doc2Path = `empresas/${company.companyId}/poliza-${randomUUID()}.pdf`;
    const doc3Path = `empresas/${company.companyId}/representante-${randomUUID()}.pdf`;

    await container.adapters.storage.upload('documentos-verificacion', doc1Path, minimalPdf(), 'application/pdf');
    await container.adapters.storage.upload('documentos-verificacion', doc2Path, minimalPdf(), 'application/pdf');
    await container.adapters.storage.upload('documentos-verificacion', doc3Path, minimalPdf(), 'application/pdf');

    run.registry.addFile('documentos-verificacion', doc1Path);
    run.registry.addFile('documentos-verificacion', doc2Path);
    run.registry.addFile('documentos-verificacion', doc3Path);

    await run.pool.query(
      `insert into public.documento_verificacion_empresa (id_verificacion_empresa, tipo, archivo_url) values
       ($1, 'rnc', $2),
       ($1, 'poliza', $3),
       ($1, 'representante_legal', $4)`,
      [companyVerificationId, cipher.encrypt(doc1Path, DOCUMENT_PATH_CONTEXT), cipher.encrypt(doc2Path, DOCUMENT_PATH_CONTEXT), cipher.encrypt(doc3Path, DOCUMENT_PATH_CONTEXT)]);
    run.registry.addRow('public.documento_verificacion_empresa', companyVerificationId);

    // Crear personal con verificación pendiente
    const staff = await run.factory.verifiedStaff(company);
    await run.pool.query("update public.personal set estado_verificacion = 'pendiente' where id_personal = $1", [staff.profileId]);
    const staffVerificationId = (await run.pool.query<{ id: string }>(
      'insert into public.verificacion_personal (id_personal) values ($1) returning id_verificacion_personal as id',
      [staff.profileId])).rows[0]!.id;
    run.registry.addRow('public.verificacion_personal', staffVerificationId);

    // Subir documentos de personal
    // Tipos válidos para personal: 'cedula', 'antecedentes_penales' (de acuerdo al enum tipo_documento_verificacion)
    const doc4Path = `empresas/${company.companyId}/personal/${randomUUID()}.png`;
    const doc5Path = `empresas/${company.companyId}/personal/${randomUUID()}.png`;

    await container.adapters.storage.upload('documentos-verificacion', doc4Path, await pngImage(), 'image/png');
    await container.adapters.storage.upload('documentos-verificacion', doc5Path, await pngImage(), 'image/png');

    run.registry.addFile('documentos-verificacion', doc4Path);
    run.registry.addFile('documentos-verificacion', doc5Path);

    await run.pool.query(
      `insert into public.documento_verificacion_personal (id_verificacion_personal, tipo, archivo_url) values
       ($1, 'cedula', $2),
       ($1, 'antecedentes_penales', $3)`,
      [staffVerificationId, cipher.encrypt(doc4Path, STAFF_DOCUMENT_PATH_CONTEXT), cipher.encrypt(doc5Path, STAFF_DOCUMENT_PATH_CONTEXT)]);
    run.registry.addRow('public.documento_verificacion_personal', staffVerificationId);

    // Obtener la lista de verificaciones
    const res = await request(app).get(api('/admin/verificaciones')).set(superadmin).query({ idEmpresa: company.companyId, limite: 50 });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);

    // Buscar la verificación de empresa
    const companyVerif = res.body.elementos.find((e: { idVerificacion: string }) => e.idVerificacion === companyVerificationId);
    expect(companyVerif).toBeDefined();
    expect(companyVerif.documentos).toBeInstanceOf(Array);
    expect(companyVerif.documentos).toHaveLength(3);
    // El orden es alfabético: poliza < rnc < representante_legal (pero representante_legal empieza con 'r' también)
    // Verificar usando toEqual ligeramente diferente o verificar que contiene los tipos esperados
    const tipoEmpresaSet = new Set(companyVerif.documentos.map((d: { tipo: string }) => d.tipo));
    expect(tipoEmpresaSet).toEqual(new Set(['poliza', 'rnc', 'representante_legal']));

    // Buscar la verificación de personal
    const staffVerif = res.body.elementos.find((e: { idVerificacion: string }) => e.idVerificacion === staffVerificationId);
    expect(staffVerif).toBeDefined();
    expect(staffVerif.documentos).toBeInstanceOf(Array);
    expect(staffVerif.documentos).toHaveLength(2);
    const tipoPersonalSet = new Set(staffVerif.documentos.map((d: { tipo: string }) => d.tipo));
    expect(tipoPersonalSet).toEqual(new Set(['cedula', 'antecedentes_penales']));

    // Verificar que no hay rutas de almacenamiento ni URLs en la respuesta
    for (const elem of res.body.elementos) {
      for (const doc of elem.documentos) {
        expect(doc).not.toHaveProperty('idDocumento');
        expect(doc).not.toHaveProperty('archivo_url');
        expect(JSON.stringify(doc)).not.toMatch(/http/);
      }
    }
    // RS-15: ni la ruta cifrada ni la real de ningún documento aparece en ninguna parte de la respuesta.
    const body = JSON.stringify(res.body);
    for (const p of [doc1Path, doc2Path, doc3Path, doc4Path, doc5Path]) expect(body).not.toContain(p);
    expect(body).not.toMatch(/archivo_url|https?:/);
  }, 180_000);
});
