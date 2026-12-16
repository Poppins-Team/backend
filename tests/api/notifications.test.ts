import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { NotificationService } from '../../src/application/notifications/contract.js';
import { notificationRoutes } from '../../src/interfaces/http/routes/v1/notifications.js';
import { BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const token = `Bearer ${BATTERY_ACTORS.find((a) => a.name === 'hogar')!.token}`;
const unused = async () => { throw new Error('no se usa aquí'); };

function appWith(calls: unknown[]) {
  const service: NotificationService = {
    list: async (_actor, q) => { calls.push(q); return { items: [], unread: 0, page: 1, limit: 20, total: 0 }; },
    markRead: unused, markAllRead: unused,
  };
  const cases = fakeCases();
  cases.notifications.inbox = service;
  return buildBatteryApp(notificationRoutes(cases), cases);
}

describe('GET /notificaciones · filtro leida [BE-011]', () => {
  it('PR-122-031 · leida=no → 400 con el campo leida [BE-011]', async () => {
    const calls: unknown[] = [];
    const res = await request(appWith(calls)).get('/api/v1/notificaciones').set('Authorization', token).query({ leida: 'no' });
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('validation_error');
    expect(res.body.error.detalles.campos.map((c: { campo: string }) => c.campo)).toContain('leida');
    expect(calls).toEqual([]);
  });

  it('PR-122-032 · leida=false llega al caso de uso con read: false, leida=true con read: true [BE-011]', async () => {
    const calls: unknown[] = [];
    const app = appWith(calls);
    expect((await request(app).get('/api/v1/notificaciones').set('Authorization', token).query({ leida: 'false' })).status).toBe(200);
    expect((await request(app).get('/api/v1/notificaciones').set('Authorization', token).query({ leida: 'true' })).status).toBe(200);
    expect(calls).toEqual([{ read: false }, { read: true }]);
  });

  it('PR-122-033 · sin leida no se pasa ningún filtro [BE-011]', async () => {
    const calls: unknown[] = [];
    expect((await request(appWith(calls)).get('/api/v1/notificaciones').set('Authorization', token)).status).toBe(200);
    expect(calls).toEqual([{}]);
  });
});
