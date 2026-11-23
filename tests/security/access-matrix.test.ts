import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import {
  ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, concretePath, fakeCases, FOREIGN_RESOURCE, levelsAllowed, OWN_RESOURCE, probeRoutes, sampleBody, sampleHeaders, sampleQuery,
} from '../support/security/access-battery.js';

/**
 * Baterías S1–S4 (§10.3) sobre TODAS las rutas declaradas en /api/v1 (las enumera `v1Routes`) más las rutas de
 * prueba de CP2.2. Cada checkpoint que agregue rutas queda cubierto sin tocar este archivo.
 */
const cases = fakeCases();
const routes: RouteDefinition[] = [...v1Routes(cases), ...probeRoutes()];
const app = buildBatteryApp(routes, cases);
const protectedRoutes = routes.filter((r) => !r.roles.includes('anonymous'));

const call = (r: RouteDefinition, token?: string, path = concretePath(r.path)) => {
  const t = request(app)[r.method](`/api/v1${path}`).query(sampleQuery(r)).send(sampleBody(r) ?? undefined);
  const headers = sampleHeaders(r);
  for (const [name, value] of Object.entries(headers)) {
    t.set(name, value);
  }
  return token ? t.set('Authorization', `Bearer ${token}`) : t;
};
const label = (r: RouteDefinition) => `${r.method.toUpperCase()} ${r.path}`;

describe('batería de autorización', () => {
  it('PR-22-011 · toda ruta no anónima responde 401 sin token, con un token desconocido o con uno mal formado [S1, RS-01]', async () => {
    expect(protectedRoutes.length).toBeGreaterThan(0);
    for (const r of protectedRoutes) {
      expect((await call(r)).status, label(r)).toBe(401);
      expect((await call(r, 'aaa.desconocido.zzz')).status, label(r)).toBe(401);
      expect((await call(r, 'no-es-un-jwt')).status, label(r)).toBe(401);
    }
  });

  it('PR-22-012 · en cada ruta, cada rol no declarado recibe 403 y cada nivel de administrador no permitido recibe 403 [S2, RS-06]', async () => {
    let checks = 0;
    for (const r of protectedRoutes) {
      for (const a of BATTERY_ACTORS) {
        const roleDeclared = r.roles.includes(a.actor.role);
        const levelAllowed = a.actor.role !== 'administrador' || levelsAllowed(r).includes(a.actor.level!);
        if (roleDeclared && levelAllowed) continue;
        const res = await call(r, a.token);
        expect(res.status, `${a.name} → ${label(r)}`).toBe(403);
        expect(res.body.error.codigo).toBe('prohibido');
        checks++;
      }
    }
    expect(checks).toBeGreaterThan(0);
  });

  it('PR-22-013 · un administrador con sesión aal1 recibe 403 aal2_requerido en todo /admin/*, aun siendo superadmin [S4, RS-05, D-34]', async () => {
    const adminRoutes = protectedRoutes.filter((r) => r.path.startsWith('/admin'));
    expect(adminRoutes.length).toBeGreaterThan(0);
    for (const r of adminRoutes) {
      expect(r.aal2, label(r)).toBe(true);
      const res = await call(r, ADMIN_AAL1.token);
      expect(res.status, label(r)).toBe(403);
      expect(res.body.error.codigo).toBe('aal2_requerido');
    }
  });

  it('PR-22-014 · cada ruta con :id responde 404 a un id ajeno, inexistente o mal formado, y 200 al propio [S3, RS-07]', async () => {
    const withId = protectedRoutes.filter((r) => r.path.includes(':'));
    expect(withId.length).toBeGreaterThan(0);
    for (const r of withId) {
      const owner = BATTERY_ACTORS.find((a) => r.roles.includes(a.actor.role))!;
      expect((await call(r, owner.token)).status, `${label(r)} inexistente`).toBe(404);
      expect((await call(r, owner.token, r.path.replace(/:[A-Za-z_]+/, 'no-es-uuid'))).status, `${label(r)} mal formado`).toBe(404);
    }
    const probe = withId.find((r) => r.path === '/prueba/hogar/recursos/:id')!;
    const household = BATTERY_ACTORS[0]!;
    const foreign = await call(probe, household.token, `/prueba/hogar/recursos/${FOREIGN_RESOURCE}`);
    expect(foreign.status).toBe(404);
    expect(foreign.body.error).toEqual({ codigo: 'no_encontrado', mensaje: 'Recurso no encontrado', referencia: expect.any(String) });
    expect((await call(probe, household.token, `/prueba/hogar/recursos/${OWN_RESOURCE}`)).status).toBe(200);
  });

  it('PR-22-015 · cada rol y cada nivel declarado sí pasa por sus rutas de prueba (la batería no niega todo) [S2, CP2.2]', async () => {
    for (const r of probeRoutes().filter((x) => !x.path.includes(':'))) {
      const allowed = BATTERY_ACTORS.filter((a) => r.roles.includes(a.actor.role)
        && (a.actor.role !== 'administrador' || levelsAllowed(r).includes(a.actor.level!)));
      expect(allowed.length, label(r)).toBeGreaterThan(0);
      for (const a of allowed) expect((await call(r, a.token)).status, `${a.name} → ${label(r)}`).toBe(200);
    }
  });
});
