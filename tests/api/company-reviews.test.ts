import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { CompanyInsightsService } from '../../src/application/company_operations/contract.js';
import { companyReviewsPageSchema } from '../../src/interfaces/http/schemas/company/insights.schema.js';
import { companyInsightRoutes } from '../../src/interfaces/http/routes/v1/company-insights.js';
import { BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const token = `Bearer ${BATTERY_ACTORS.find((a) => a.name === 'responsable')!.token}`;
const unused = async () => { throw new Error('no se usa aquí'); };
const emptySummary = { average: 0, total: 0, byStars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };

function appWith(calls: unknown[]) {
  const service: CompanyInsightsService = {
    metrics: unused, metricsCsv: unused, payments: unused, reportReview: unused,
    reviews: async (_actor, q) => { calls.push(q); return { items: [], total: 0, page: 1, limit: 20, summary: emptySummary }; },
  };
  const cases = fakeCases();
  cases.company.insights = service;
  return buildBatteryApp(companyInsightRoutes(cases), cases);
}
const get = (app: ReturnType<typeof appWith>, query: Record<string, unknown>) =>
  request(app).get('/api/v1/empresa/resenas').set('Authorization', token).query(query as Record<string, string>);

describe('GET /empresa/resenas · calificacion, orden y resumen [BE-012]', () => {
  it('PR-123-001 · calificacion fuera de 1–5 o no entera y orden desconocido → 400 sin llegar al caso de uso [BE-012]', async () => {
    const calls: unknown[] = [];
    const app = appWith(calls);
    for (const query of [{ calificacion: 6 }, { calificacion: 0 }, { calificacion: 'x' }, { calificacion: 2.5 }, { calificacion: [1, 9] }, { orden: 'precio' }, { direccion: 'arriba' }]) {
      const res = await get(app, query);
      expect(res.status, JSON.stringify(query)).toBe(400);
      expect(res.body.error.codigo).toBe('validation_error');
    }
    expect(calls).toEqual([]);
  });

  it('PR-123-002 · calificacion acepta un valor o varios (sin repetidos) y llega como arreglo con orden y dirección [BE-012]', async () => {
    const calls: unknown[] = [];
    const app = appWith(calls);
    expect((await get(app, { calificacion: 3 })).status).toBe(200);
    expect((await get(app, { calificacion: [1, 2] })).status).toBe(200);
    expect((await get(app, { calificacion: [2, 2, 1], orden: 'calificacion', direccion: 'desc' })).status).toBe(200);
    expect((await get(app, {})).status).toBe(200);
    expect(calls).toEqual([
      { ratings: [3] }, { ratings: [1, 2] }, { ratings: [2, 1], sort: 'calificacion', direction: 'desc' }, {},
    ]);
  });

  it('PR-123-003 · la respuesta lleva resumen {promedio, total, porEstrellas} con las cinco claves, y el esquema lo exige [BE-012]', async () => {
    const calls: unknown[] = [];
    const res = await get(appWith(calls), {});
    expect(res.body.resumen).toEqual({ promedio: 0, total: 0, porEstrellas: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
    const page = { elementos: [], pagina: 1, limite: 20, total: 0 };
    expect(companyReviewsPageSchema.safeParse({ ...page, resumen: res.body.resumen }).success).toBe(true);
    expect(companyReviewsPageSchema.safeParse(page).success).toBe(false);
    expect(companyReviewsPageSchema.safeParse({ ...page, resumen: { promedio: 4, total: 1, porEstrellas: { 1: 0, 2: 0, 3: 0, 4: 1 } } }).success).toBe(false);
  });
});
