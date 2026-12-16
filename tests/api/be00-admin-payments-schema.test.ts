import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AdminPaymentsService } from '../../src/application/payments/contract.js';
import { adminPaymentRoutes } from '../../src/interfaces/http/routes/v1/admin-payments.js';
import { ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const token = (name: string) => `Bearer ${[...BATTERY_ACTORS, ADMIN_AAL1].find((a) => a.name === name)!.token}`;

function app() {
  const svc: AdminPaymentsService = {
    list: async () => ({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
      summary: { grossCents: 0, commissionCents: 0, netCents: 0, refundedCents: 0, count: 0 },
    }),
    get: async () => { throw new Error('no se usa aquí'); },
    refund: async () => { throw new Error('no se usa aquí'); },
    pendingRefunds: async () => ({ items: [], page: 1, limit: 20, total: 0 }),
    settle: async () => { throw new Error('no se usa aquí'); },
    reconcile: async () => { throw new Error('no se usa aquí'); },
    setCommission: async () => { throw new Error('no se usa aquí'); },
    retryRefund: async () => ({ state: 'en_cola' }),
  };
  const cases = fakeCases();
  cases.admin.payments = svc;
  return buildBatteryApp(adminPaymentRoutes(cases), cases);
}

describe('BE-015 · GET /admin/pagos devuelve resumen con totales del conjunto filtrado', () => {
  it('PR-123-035 · la respuesta incluye resumen con las cinco cifras enteras [BE-015]', async () => {
    const a = app();
    const finance = token('administrador-finanzas');
    const res = await request(a).get('/api/v1/admin/pagos').set('Authorization', finance);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('elementos');
    expect(res.body).toHaveProperty('pagina');
    expect(res.body).toHaveProperty('limite');
    expect(res.body).toHaveProperty('total');
    expect(res.body).toHaveProperty('resumen');
    expect(res.body.resumen).toHaveProperty('brutoCentavos');
    expect(res.body.resumen).toHaveProperty('comisionCentavos');
    expect(res.body.resumen).toHaveProperty('netoCentavos');
    expect(res.body.resumen).toHaveProperty('reembolsadoCentavos');
    expect(res.body.resumen).toHaveProperty('cantidad');
    expect(typeof res.body.resumen.brutoCentavos).toBe('number');
    expect(typeof res.body.resumen.comisionCentavos).toBe('number');
    expect(typeof res.body.resumen.netoCentavos).toBe('number');
    expect(typeof res.body.resumen.reembolsadoCentavos).toBe('number');
    expect(typeof res.body.resumen.cantidad).toBe('number');
    expect(Number.isInteger(res.body.resumen.brutoCentavos)).toBe(true);
    expect(Number.isInteger(res.body.resumen.comisionCentavos)).toBe(true);
    expect(Number.isInteger(res.body.resumen.netoCentavos)).toBe(true);
    expect(Number.isInteger(res.body.resumen.reembolsadoCentavos)).toBe(true);
    expect(Number.isInteger(res.body.resumen.cantidad)).toBe(true);
    expect(res.body.resumen.brutoCentavos).toBeGreaterThanOrEqual(0);
    expect(res.body.resumen.comisionCentavos).toBeGreaterThanOrEqual(0);
    expect(res.body.resumen.netoCentavos).toBeGreaterThanOrEqual(0);
    expect(res.body.resumen.reembolsadoCentavos).toBeGreaterThanOrEqual(0);
    expect(res.body.resumen.cantidad).toBeGreaterThanOrEqual(0);
  });
});