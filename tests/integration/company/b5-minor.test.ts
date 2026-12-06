import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestCompany } from '../../support/factories.js';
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

describe('B5 · ajustes menores', () => {
  it('PB-20 · el motivo del reporte de una reseña llega a la administración; opcional, de 3 a 500 caracteres [DB-016]', async () => {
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

  it('PB-21 · un cupo que se solapa con otro de la empresa → 409 slot_overlap; uno contiguo se acepta [DB-017]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    expect((await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(5, 13), capacidad: 2 })).status).toBe(201);
    const overlap = await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(5, 14), capacidad: 2 });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.codigo).toBe('slot_overlap');
    expect((await request(app).post(api('/empresa/cupos')).set(h).send({ ...at(5, 16), capacidad: 2 })).status).toBe(201);
  }, 120_000);
});
