import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import {
  BATTERY_ACTORS, buildBatteryApp, concretePath, fakeCases, sampleBody, sampleHeaders,
} from '../support/security/access-battery.js';

/**
 * PB-50 (BACKEND-3 G8, Anexo B): `/admin/ajustes*` es de `finance_adjustments`: superadmin y finanzas, también la
 * lista. Operaciones y soporte reciben 403 en las tres rutas. Adenda de G8: la lectura del personal desde el
 * administrador pasa a `view_accounts`, para que finanzas no la lea.
 */
const cases = fakeCases();
const routes: RouteDefinition[] = v1Routes(cases);
const app = buildBatteryApp(routes, cases);
const token = (level: string) => BATTERY_ACTORS.find((a) => a.name === `administrador-${level}`)!.token;

const call = (r: RouteDefinition, level: string) => {
  const t = request(app)[r.method](`/api/v1${concretePath(r.path)}`).send(sampleBody(r) ?? undefined);
  for (const [name, value] of Object.entries(sampleHeaders(r))) t.set(name, value);
  return t.set('Authorization', `Bearer ${token(level)}`);
};
const find = (keys: readonly string[]) => routes.filter((r) => keys.includes(`${r.method} ${r.path}`));

const G8_ROUTES = ['get /admin/ajustes', 'post /admin/ajustes', 'post /admin/ajustes/:id/anular'];
const STAFF_READS = ['get /admin/empresas/:id/personal', 'get /admin/personal/:id'];

describe('PB-50 · ajustes de dinero por nivel', () => {
  it('PR-113-012 · PB-50 · operaciones y soporte → 403 en las 3 rutas de ajustes; superadmin y finanzas pasan la autorización [Anexo B, finance_adjustments]', async () => {
    const adjustments = find(G8_ROUTES);
    expect(adjustments.map((r) => `${r.method} ${r.path}`).sort()).toEqual([...G8_ROUTES].sort());
    for (const r of adjustments) {
      expect(r.aal2, `${r.method} ${r.path} sin aal2`).toBe(true);
      if (r.method !== 'get') {
        expect(r.reason, `${r.method} ${r.path} sin motivo`).toBe(true);
        expect(r.sensitive, `${r.method} ${r.path} no es sensible`).toBe(true);
      }
      for (const level of ['operaciones', 'soporte']) {
        const res = await call(r, level);
        expect(res.status, `${level} ${r.method} ${r.path}`).toBe(403);
      }
      for (const level of ['superadmin', 'finanzas']) {
        const res = await call(r, level);
        expect(res.status, `${level} ${r.method} ${r.path}: ${JSON.stringify(res.body)}`).not.toBe(403);
      }
    }
  });

  it('PR-113-013 · Adenda G8 · leer el personal (lista de la empresa y detalle) es view_accounts: finanzas → 403; superadmin, operaciones y soporte pasan [BACKEND-3 G8]', async () => {
    const reads = find(STAFF_READS);
    expect(reads).toHaveLength(2);
    for (const r of reads) {
      expect((await call(r, 'finanzas')).status, `finanzas ${r.path}`).toBe(403);
      for (const level of ['superadmin', 'operaciones', 'soporte']) {
        const res = await call(r, level);
        expect(res.status, `${level} ${r.path}: ${JSON.stringify(res.body)}`).not.toBe(403);
      }
    }
  });
});
