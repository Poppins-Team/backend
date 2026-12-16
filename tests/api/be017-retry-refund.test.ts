import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { AdminPaymentsService } from '../../src/application/payments/contract.js';
import { Conflict, NotFound } from '../../src/shared/errors.js';
import { adminPaymentRoutes } from '../../src/interfaces/http/routes/v1/admin-payments.js';
import { ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const token = (name: string): string => `Bearer ${[...BATTERY_ACTORS, ADMIN_AAL1].find((a) => a.name === name)!.token}`;
const url = (id: string): string => `/api/v1/admin/reembolsos/${id}/reintentar`;

function setup(retryRefund: AdminPaymentsService['retryRefund'] = async () => ({ state: 'en_cola' })) {
  const retry = vi.fn(retryRefund);
  const unused = async () => { throw new Error('no se usa aquí'); };
  const svc: AdminPaymentsService = {
    list: unused, get: unused, refund: unused, pendingRefunds: unused, settle: unused, reconcile: unused, setCommission: unused,
    retryRefund: retry,
  };
  const cases = fakeCases();
  cases.admin.payments = svc;
  return { app: buildBatteryApp(adminPaymentRoutes(cases), cases), retry };
}

describe('BE-017 · POST /admin/reembolsos/:id/reintentar', () => {
  it('PR-125-005 · sin motivo, con motivo de 4 o de 501 caracteres → 400 sobre el campo motivo y no llega al caso de uso [BE-017]', async () => {
    const { app, retry } = setup();
    for (const body of [{}, { motivo: 'abcd' }, { motivo: 'x'.repeat(501) }]) {
      const res = await request(app).post(url(randomUUID())).set('Authorization', token('administrador-finanzas')).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe('validation_error');
      expect(JSON.stringify(res.body.error.detalles)).toContain('motivo');
    }
    expect(retry).not.toHaveBeenCalled();
  });

  it('PR-125-006 · sin aal2, operaciones y soporte → 403; sin token → 401; ninguno llega al caso de uso [BE-017, Anexo B]', async () => {
    const { app, retry } = setup();
    const body = { motivo: 'Fallo temporal de la pasarela' };
    for (const who of ['superadmin-aal1', 'administrador-operaciones', 'administrador-soporte']) {
      const res = await request(app).post(url(randomUUID())).set('Authorization', token(who)).send(body);
      expect(res.status, who).toBe(403);
    }
    const anon = await request(app).post(url(randomUUID())).send(body);
    expect(anon.status).toBe(401);
    expect(retry).not.toHaveBeenCalled();
  });

  it('PR-125-007 · superadmin y finanzas obtienen 202 {estado:"en_cola"} y el caso de uso recibe el id y el motivo [BE-017]', async () => {
    const { app, retry } = setup();
    for (const who of ['administrador-superadmin', 'administrador-finanzas']) {
      const id = randomUUID();
      const res = await request(app).post(url(id)).set('Authorization', token(who)).send({ motivo: 'Fallo temporal de la pasarela' });
      expect(res.status, who).toBe(202);
      expect(res.body).toEqual({ estado: 'en_cola' });
      expect(retry).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'administrador' }), id, 'Fallo temporal de la pasarela');
    }
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it('PR-125-008 · refund_not_found del caso de uso → 404 con ese código; refund_not_exhausted → 409 con ese código [BE-017]', async () => {
    const missing = setup(async () => { throw new NotFound('Reembolso pendiente no encontrado', 'refund_not_found'); });
    const r404 = await request(missing.app).post(url(randomUUID())).set('Authorization', token('administrador-finanzas')).send({ motivo: 'Motivo válido' });
    expect(r404.status).toBe(404);
    expect(r404.body.error.codigo).toBe('refund_not_found');

    const queued = setup(async () => { throw new Conflict('El reembolso no está agotado', 'refund_not_exhausted'); });
    const r409 = await request(queued.app).post(url(randomUUID())).set('Authorization', token('administrador-finanzas')).send({ motivo: 'Motivo válido' });
    expect(r409.status).toBe(409);
    expect(r409.body.error.codigo).toBe('refund_not_exhausted');
  });
});
