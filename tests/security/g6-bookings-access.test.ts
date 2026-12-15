import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import {
  BATTERY_ACTORS, buildBatteryApp, concretePath, fakeCases, sampleBody, sampleHeaders,
} from '../support/security/access-battery.js';

/**
 * PB-45 (BACKEND-3 G6, Anexo B): las escrituras de reservas del administrador (crear, asignar, reasignar, reprogramar,
 * resolver la revisión, editar y cancelar) son de `manage_bookings`: superadmin y operaciones. Soporte y finanzas
 * reciben 403 en todas, con un cuerpo válido. La lectura nueva (personal sugerido) es `view_bookings`.
 */
const cases = fakeCases();
const routes: RouteDefinition[] = v1Routes(cases);
const app = buildBatteryApp(routes, cases);

const G6_WRITES = [
  'post /admin/reservas', 'patch /admin/reservas/:id', 'post /admin/reservas/:id/asignar', 'post /admin/reservas/:id/reasignar',
  'post /admin/reservas/:id/reprogramar', 'post /admin/reservas/:id/resolver-revision', 'post /admin/reservas/:id/cancelar',
];
const writes = routes.filter((r) => G6_WRITES.includes(`${r.method} ${r.path}`));
const token = (level: string) => BATTERY_ACTORS.find((a) => a.name === `administrador-${level}`)!.token;

const call = (r: RouteDefinition, level: string) => {
  const t = request(app)[r.method](`/api/v1${concretePath(r.path)}`).send(sampleBody(r) ?? undefined);
  for (const [name, value] of Object.entries(sampleHeaders(r))) t.set(name, value);
  return t.set('Authorization', `Bearer ${token(level)}`);
};

describe('PB-45 · reservas del administrador por nivel', () => {
  it('PR-113-010 · PB-45 · soporte y finanzas → 403 en las 7 escrituras de G6; superadmin y operaciones pasan la autorización (la reserva no existe: 404) [Anexo B, manage_bookings]', async () => {
    expect(writes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([...G6_WRITES].sort());
    for (const r of writes) {
      expect(r.reason, `${r.method} ${r.path} sin motivo`).toBe(true);
      expect(r.sensitive, `${r.method} ${r.path} no es sensible`).toBe(true);
      for (const level of ['soporte', 'finanzas']) {
        const res = await call(r, level);
        expect(res.status, `${level} ${r.method} ${r.path}`).toBe(403);
      }
      for (const level of ['superadmin', 'operaciones']) {
        const res = await call(r, level);
        expect(res.status, `${level} ${r.method} ${r.path}: ${JSON.stringify(res.body)}`).toBe(404);
      }
    }
  });

  it('PR-113-011 · PB-45 · la lectura nueva (personal sugerido) es view_bookings: todos los niveles pasan la autorización [BACKEND-3 PB-45]', async () => {
    const suggested = routes.find((r) => r.method === 'get' && r.path === '/admin/reservas/:id/personal-sugerido')!;
    for (const level of ['superadmin', 'operaciones', 'soporte', 'finanzas']) {
      expect((await call(suggested, level)).status, level).toBe(404);
    }
  });
});
