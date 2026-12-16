import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { CompanyTicketService } from '../../src/application/support/contract.js';
import { companyInsightRoutes } from '../../src/interfaces/http/routes/v1/company-insights.js';
import { BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const token = `Bearer ${BATTERY_ACTORS.find((a) => a.name === 'responsable')!.token}`;
const unused = async () => { throw new Error('no se usa aquí'); };

function appWith(calls: unknown[]) {
  const service: CompanyTicketService = {
    open: unused, get: unused, addMessage: unused,
    list: async (_actor, q) => { calls.push(q); return { items: [], total: 0, page: 1, limit: 20 }; },
  };
  const cases = fakeCases();
  cases.company.tickets = service;
  return buildBatteryApp(companyInsightRoutes(cases), cases);
}

describe('GET /empresa/tickets · filtros estado y q [BE-010]', () => {
  it('PR-122-022 · estado=cerrado → 400 con el campo estado y no llega al caso de uso [BE-010]', async () => {
    const calls: unknown[] = [];
    const res = await request(appWith(calls)).get('/api/v1/empresa/tickets').set('Authorization', token).query({ estado: 'cerrado' });
    expect(res.status).toBe(400);
    expect(res.body.error.detalles.campos.map((c: { campo: string }) => c.campo)).toContain('estado');
    expect(calls).toEqual([]);
  });

  it('PR-122-023 · estado=resuelto&q=ab llega al caso de uso con ambos; sin parámetros no hay filtro [BE-010]', async () => {
    const calls: unknown[] = [];
    const app = appWith(calls);
    expect((await request(app).get('/api/v1/empresa/tickets').set('Authorization', token).query({ estado: 'resuelto', q: ' ab ' })).status).toBe(200);
    expect((await request(app).get('/api/v1/empresa/tickets').set('Authorization', token)).status).toBe(200);
    expect(calls).toEqual([{ state: 'resuelto', query: 'ab' }, {}]);
  });

  it('PR-122-024 · q vacío o de más de 100 caracteres → 400 [BE-010]', async () => {
    const calls: unknown[] = [];
    const app = appWith(calls);
    expect((await request(app).get('/api/v1/empresa/tickets').set('Authorization', token).query({ q: '   ' })).status).toBe(400);
    expect((await request(app).get('/api/v1/empresa/tickets').set('Authorization', token).query({ q: 'x'.repeat(101) })).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
