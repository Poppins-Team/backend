import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { CompanyPayment, CompanyInsightsService } from '../../src/application/company_operations/contract.js';
import { companyPaymentsPageSchema } from '../../src/interfaces/http/schemas/company/insights.schema.js';
import { companyInsightRoutes } from '../../src/interfaces/http/routes/v1/company-insights.js';
import { BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const token = (name: string) => `Bearer ${BATTERY_ACTORS.find((a) => a.name === name)!.token}`;

interface PaymentsFilter {
  settlementState?: 'por_liquidar' | 'liquidada';
  query?: string;
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
}

function app(service: CompanyInsightsService) {
  const cases = fakeCases();
  cases.company.insights = service;
  return buildBatteryApp(companyInsightRoutes(cases), cases);
}

describe('GET /empresa/pagos · filtros q y rango de fechas [BE-009]', () => {
  it('PR-122-015 · q de 1 carácter → 400 con mensaje validación asociado al campo q [BE-009]', async () => {
    const svc: CompanyInsightsService = {
      metrics: async () => { throw new Error('no se usa aquí'); },
      metricsCsv: async () => { throw new Error('no se usa aquí'); },
      payments: async () => { throw new Error('no se usa aquí'); },
      reviews: async () => { throw new Error('no se usa aquí'); },
      reportReview: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/pagos').set('Authorization', token('responsable'))
      .query({ q: 'a' });
    expect(resp.status).toBe(400);
    expect(resp.body.error.codigo).toBe('validation_error');
    expect(resp.body.error.detalles.campos.map((c: { campo: string }) => c.campo)).toContain('q');
  });

  it('PR-122-016 · q de 2 caracteres válidos, desde y hasta válidos → pasa al caso de uso con query, from y to [BE-009]', async () => {
    let filter: PaymentsFilter = {};
    const svc: CompanyInsightsService = {
      metrics: async () => { throw new Error('no se usa aquí'); },
      metricsCsv: async () => { throw new Error('no se usa aquí'); },
      payments: async (_actor, q) => { filter = q; return { items: [], summary: { pendingNetCents: 0 }, total: 0, page: 1, limit: 20 }; },
      reviews: async () => { throw new Error('no se usa aquí'); },
      reportReview: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const from = new Date('2024-01-01T00:00:00.000Z');
    const to = new Date('2024-01-31T00:00:00.000Z');
    const resp = await request(a).get('/api/v1/empresa/pagos').set('Authorization', token('responsable'))
      .query({ q: 'POP-21', desde: from.toISOString(), hasta: to.toISOString() });
    expect(resp.status).toBe(200);
    expect(filter).toEqual({ query: 'POP-21', from, to });
  });

  it('PR-122-017 · fecha desde inválida → 400 [BE-009]', async () => {
    const svc: CompanyInsightsService = {
      metrics: async () => { throw new Error('no se usa aquí'); },
      metricsCsv: async () => { throw new Error('no se usa aquí'); },
      payments: async () => { throw new Error('no se usa aquí'); },
      reviews: async () => { throw new Error('no se usa aquí'); },
      reportReview: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/pagos').set('Authorization', token('responsable'))
      .query({ desde: 'no-es-una-fecha' });
    expect(resp.status).toBe(400);
  });

  it('PR-122-018 · q con caracteres especiales SQL (% y _) se tratan como texto literal [BE-009]', async () => {
    let filter: PaymentsFilter = {};
    const svc: CompanyInsightsService = {
      metrics: async () => { throw new Error('no se usa aquí'); },
      metricsCsv: async () => { throw new Error('no se usa aquí'); },
      payments: async (_actor, q) => { filter = q; return { items: [] as CompanyPayment[], summary: { pendingNetCents: 0 }, total: 0, page: 1, limit: 20 }; },
      reviews: async () => { throw new Error('no se usa aquí'); },
      reportReview: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/pagos').set('Authorization', token('responsable'))
      .query({ q: '%__a%' });
    expect(resp.status).toBe(200);
    // El valor debe ser pasado sin escapar (el escape lo hace el repo)
    expect(filter).toEqual({ query: '%__a%' });
  });
});

describe('GET /empresa/pagos · resumen del neto por liquidar [BE-014]', () => {
  it('PR-123-023 · la respuesta lleva resumen.netoPorLiquidarCentavos entero (también negativo) y el esquema lo exige [BE-014]', async () => {
    const svc: CompanyInsightsService = {
      metrics: async () => { throw new Error('no se usa aquí'); },
      metricsCsv: async () => { throw new Error('no se usa aquí'); },
      payments: async () => ({ items: [], summary: { pendingNetCents: -3_000 }, total: 0, page: 1, limit: 20 }),
      reviews: async () => { throw new Error('no se usa aquí'); },
      reportReview: async () => { throw new Error('no se usa aquí'); },
    };
    const res = await request(app(svc)).get('/api/v1/empresa/pagos').set('Authorization', token('responsable'));
    expect(res.status).toBe(200);
    expect(res.body.resumen).toEqual({ netoPorLiquidarCentavos: -3_000 });
    const page = { elementos: [], pagina: 1, limite: 20, total: 0 };
    expect(companyPaymentsPageSchema.safeParse({ ...page, resumen: res.body.resumen }).success).toBe(true);
    expect(companyPaymentsPageSchema.safeParse(page).success).toBe(false);
    expect(companyPaymentsPageSchema.safeParse({ ...page, resumen: { netoPorLiquidarCentavos: 10.5 } }).success).toBe(false);
  });
});
