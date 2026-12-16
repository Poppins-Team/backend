import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import sharp from 'sharp';
import type { TestAccount, TestCompany } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** B5 (ORDEN-CC-BACKEND-2): ajustes menores con migración (M-017 motivo del reporte, M-018 cupos sin solape). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  const companies = run.registry.rows('public.empresa');
  for (const r of (await run.pool.query<{ id: string }>('select id_cupo as id from public.cupo where id_empresa = any($1::uuid[])', [companies])).rows) run.registry.addRow('public.cupo', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (c: TestCompany) => ({ Authorization: `Bearer ${(await run.factory.session(c.manager)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;
const at = (days: number, hour: number, hours = 3) => {
  const start = new Date(Date.now() + days * 86_400_000);
  start.setUTCHours(hour, 0, 0, 0);
  return { inicio: start.toISOString(), fin: new Date(start.getTime() + hours * 3_600_000).toISOString() };
};

const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const bigPng = () => sharp({ create: { width: 2000, height: 1200, channels: 3, background: '#3366aa' } }).png().toBuffer();

describe('B5 · ajustes menores', () => {
  it('PR-135-001 · PB-21 · la foto del personal se sube reducida a 800 px, reemplaza y borra la anterior, y sale con URL firmada en detalle, lista y seguimiento [BE-016]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const staff = await run.factory.verifiedStaff(company);
    const url = `/empresa/personal/${staff.profileId}/foto`;
    expect((await request(app).put(api(url)).set(h)).status).toBe(400);
    expect((await request(app).put(api(url)).set(h).attach('foto', Buffer.from('%PDF-1.4 no es una imagen'), 'x.pdf')).status).toBe(400);
    const first = await request(app).put(api(url)).set(h).attach('foto', await bigPng(), 'a.png');
    expect(first.status).toBe(200);
    expect(first.body.fotoUrl).toMatch(/^https?:\/\//);
    const path1 = (await run.pool.query<{ foto_url: string }>('select foto_url from public.personal where id_personal = $1', [staff.profileId])).rows[0]!.foto_url;
    const image = await sharp(Buffer.from(await (await fetch(first.body.fotoUrl)).arrayBuffer())).metadata();
    expect(Math.max(image.width ?? 0, image.height ?? 0)).toBe(800);
    const second = await request(app).put(api(url)).set(h).attach('foto', await bigPng(), 'b.png');
    expect(second.status).toBe(200);
    const path2 = (await run.pool.query<{ foto_url: string }>('select foto_url from public.personal where id_personal = $1', [staff.profileId])).rows[0]!.foto_url;
    expect(path2).not.toBe(path1);
    expect(await run.adapters.storage.exists('perfiles', path1)).toBe(false);
    expect(await run.adapters.storage.exists('perfiles', path2)).toBe(true);
    expect((await request(app).get(api('/empresa/personal')).set(h)).body[0].fotoUrl).toMatch(/^https?:\/\//);
    expect((await request(app).put(api(url)).set(await auth(await run.factory.certifiedCompany())).attach('foto', await bigPng(), 'c.png')).status).toBe(404);

    const household = await run.factory.household();
    const booking = await run.factory.booking('en_camino', { company, staff, household });
    const tracking = await request(app).get(api(`/hogar/reservas/${booking.bookingId}/seguimiento`)).set(await bearer(household));
    expect(tracking.status).toBe(200);
    expect(tracking.body.personal.fotoUrl).toMatch(/^https?:\/\//);
    await run.adapters.storage.delete('perfiles', [path2]);
  }, 180_000);

  it('PR-135-002 · PB-28 · con una política nueva, una escritura del hogar → 409 consent_required; tras POST /yo/consentimiento pasa; GET /yo trae las versiones [TRANS-011]', async () => {
    const strict = createContainer({ ...run.config, privacyPolicyVersion: '2.0' });
    const strictApp = createApp({ cases: strict.cases, http: strict.http, logger: nullLogger });
    try {
      const household = await run.factory.household();
      const h = { Authorization: `Bearer ${(await run.factory.session(household)).accessToken}` };
      // Acepta la 1.0 por la API normal (la tabla interna no se toca desde la prueba).
      expect((await request(app).post(api('/yo/consentimiento')).set(h).send({ versionPolitica: '1.0' })).status).toBe(204);
      const me = await request(strictApp).get(api('/yo')).set(h);
      expect(me.body).toMatchObject({ versionPoliticaVigente: '2.0', versionPoliticaAceptada: '1.0' });
      const blocked = await request(strictApp).patch(api('/yo')).set(h).send({ nombres: 'Nuevo' });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.codigo).toBe('consent_required');
      expect((await request(strictApp).post(api('/yo/consentimiento')).set(h).send({ versionPolitica: '2.0' })).status).toBe(204);
      expect((await request(strictApp).patch(api('/yo')).set(h).send({ nombres: 'Nuevo' })).status).toBe(200);
    } finally {
      await strict.close();
    }
  }, 120_000);


  it('PR-135-003 · PB-20 · el motivo del reporte de una reseña llega a la administración; opcional, de 3 a 500 caracteres [DB-016]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const booking = await run.factory.booking('completada', { company });
    const reviewId = await run.factory.review(booking, 1, { comment: 'Texto ofensivo' });
    expect((await request(app).post(api(`/empresa/resenas/${reviewId}/reportar`)).set(h).send({ motivo: 'ab' })).status).toBe(400);
    expect((await request(app).post(api(`/empresa/resenas/${reviewId}/reportar`)).set(h).send({ motivo: 'Contiene insultos hacia el personal' })).status).toBe(204);

    const support = { Authorization: `Bearer ${(await run.factory.session(await run.factory.admin('soporte'))).accessToken}` };
    const list = await request(app).get(api('/admin/resenas')).set(support).query({ estadoModeracion: 'reportada', idEmpresa: company.companyId });
    expect(list.body.elementos).toEqual([expect.objectContaining({
      idResena: reviewId, estadoModeracion: 'reportada', motivoReporte: 'Contiene insultos hacia el personal', fechaReporte: expect.any(String),
    })]);
  }, 120_000);

  it('PR-135-004 · PB-27 · GET /hogar/pagos trae la empresa; las reseñas públicas de una empresa certificada salen paginadas y sin datos del autor; una no certificada es 404 [BE-018, BE-019]', async () => {
    const company = await run.factory.certifiedCompany();
    const household = await run.factory.household();
    const h = await bearer(household);
    const booking = await run.factory.booking('completada', { company, household });
    await run.factory.review(booking, 5, { comment: 'Excelente' });
    const second = await run.factory.booking('completada', { company, household, slot: await run.factory.slot(company, { startsAt: new Date(Date.now() + 96 * 3_600_000) }) });
    await run.factory.review(second, 3, { comment: 'Bien' });

    const payments = await request(app).get(api('/hogar/pagos')).set(h);
    expect(payments.body.elementos[0].empresa).toEqual({ idEmpresa: company.companyId, nombreComercial: expect.any(String) });
    const page = await request(app).get(api(`/hogar/empresas/${company.companyId}/resenas`)).set(h).query({ limite: 1, pagina: 1 });
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ pagina: 1, limite: 1, total: 2 });
    expect(page.body.elementos).toHaveLength(1);
    expect(Object.keys(page.body.elementos[0]).sort()).toEqual(['calificacion', 'comentario', 'estadoModeracion', 'etiquetas', 'fecha', 'idResena']);
    await run.factory.setCompanyStatus(company, 'suspendida');
    expect((await request(app).get(api(`/hogar/empresas/${company.companyId}/resenas`)).set(h)).status).toBe(404);
  }, 180_000);

  it('PR-135-005 · PB-30 · GET /empresa/reservas filtra por idCategoria, idPersonal y q (código o cliente) con filas y total exactos [DEC-15]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const staffA = await run.factory.verifiedStaff(company);
    const staffB = await run.factory.verifiedStaff(company);
    const a = await run.factory.booking('confirmada', { company, staff: staffA });
    const b = await run.factory.booking('confirmada', { company, staff: staffB, slot: await run.factory.slot(company, { startsAt: new Date(Date.now() + 120 * 3_600_000) }) });
    const ids = (r: { body: { elementos: { idReserva: string }[] } }) => r.body.elementos.map((e) => e.idReserva).sort();
    const category = (await run.pool.query<{ id_categoria: string }>('select id_categoria from public.reserva where id_reserva = $1', [a.bookingId])).rows[0]!.id_categoria;

    const byStaff = await request(app).get(api('/empresa/reservas')).set(h).query({ idPersonal: staffA.profileId });
    expect(ids(byStaff)).toEqual([a.bookingId]);
    expect(byStaff.body.total).toBe(1);
    expect(ids(await request(app).get(api('/empresa/reservas')).set(h).query({ idCategoria: category }))).toEqual([a.bookingId, b.bookingId].sort());
    expect((await request(app).get(api('/empresa/reservas')).set(h).query({ idCategoria: run.factory ? '00000000-0000-4000-8000-000000000000' : '' })).body.total).toBe(0);
    expect(ids(await request(app).get(api('/empresa/reservas')).set(h).query({ q: b.code.toLowerCase() }))).toEqual([b.bookingId]);
    expect((await request(app).get(api('/empresa/reservas')).set(h).query({ q: '%' })).body.total).toBe(0);
    expect((await request(app).get(api('/empresa/reservas')).set(h).query({ idPersonal: 'no-es-uuid' })).status).toBe(400);
  }, 180_000);

  it('PR-135-006 · PB-22 · un cupo que se solapa → 409 slot_overlap; uno contiguo se acepta; la capacidad que supera al personal asignable avisa (advertencia) sin bloquear [DB-006, DEC-16]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const first = await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(5, 13), capacidad: 2 });
    expect(first.status).toBe(201);
    expect(first.body.advertencia).toEqual(expect.any(String)); // sin personal con horario
    const staff = await run.factory.verifiedStaff(company);
    await run.pool.query("insert into public.horario_personal (id_personal, dia, hora_inicio, hora_fin) select $1, d, '00:00', '23:59' from generate_series(1, 7) d", [staff.profileId]);
    const covered = await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(7, 13), capacidad: 1 });
    expect(covered.status).toBe(201);
    expect(covered.body).not.toHaveProperty('advertencia');
    const exceeded = await request(app).patch(api(`/empresa/cupos/${covered.body.idCupo}`)).set(h).send({ capacidad: 3 });
    expect(exceeded.status).toBe(200);
    expect(exceeded.body.advertencia).toEqual(expect.any(String));
    const overlap = await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(5, 14), capacidad: 2 });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.codigo).toBe('slot_overlap');
    expect((await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(5, 16), capacidad: 2 })).status).toBe(201);
  }, 120_000);
});
