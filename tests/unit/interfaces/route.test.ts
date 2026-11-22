import type { RequestHandler } from 'express';
import { describe, expect, it } from 'vitest';
import type { CasosDeUso } from '../../../src/application/use-cases.js';
import { route, summarizeRoutes, assertUniqueRoutes, type RouteInput } from '../../../src/interfaces/http/routes/route.js';
import { v1Routes } from '../../../src/interfaces/http/routes/v1/index.js';
import { unusedAccountService, unusedService } from '../../support/doubles/unused-account-service.js';

const handler: RequestHandler = (_req, res) => { res.end(); };
const base: RouteInput = { method: 'get', path: '/x', roles: ['hogar'], handler };

const fakeCases: CasosDeUso = {
  salud: { consultar: async () => ({ estado: 'ok', componentes: {}, fecha: '' }), consultarPreparacion: async () => ({ estado: 'ok', componentes: {}, fecha: '' }) },
  identity: { authenticate: async () => { throw new Error('no se usa'); }, authorize: async (actor) => actor, checkActiveSession: async () => undefined, accounts: unusedAccountService(), registration: unusedService('RegistrationService'), profile: unusedService('ProfileService') },
  catalog: unusedService('CatalogService'),
};

describe('declaración de rutas', () => {
  it('PR-21-016 · route() aplica los valores por defecto y rechaza declaraciones inválidas (roles vacíos, anonymous mezclado, anonymous sensible, levels sin administrador, /admin sin aal2, camino sin /) [CP2.1, D-34, RS-06]', () => {
    expect(summarizeRoutes([route(base)])).toEqual([
      { method: 'get', path: '/x', roles: ['hogar'], sensitive: false, aal2: false, gate: 'standard' },
    ]);
    expect(route({ ...base, path: '/admin/cuentas', roles: ['administrador'], levels: ['superadmin'], aal2: true, sensitive: true }))
      .toMatchObject({ levels: ['superadmin'], aal2: true, sensitive: true });

    const invalid: Partial<RouteInput>[] = [
      { roles: [] },
      { roles: ['anonymous', 'hogar'] },
      { roles: ['anonymous'], sensitive: true },
      { roles: ['anonymous'], aal2: true },
      { roles: ['hogar'], levels: ['soporte'] },
      { path: '/admin/cuentas', roles: ['administrador'] },
      { path: '/admin', roles: ['administrador'], aal2: false },
      { path: 'sin-barra' },
    ];
    for (const change of invalid) expect(() => route({ ...base, ...change }), JSON.stringify(change)).toThrow(/Ruta mal declarada/);

    expect(() => assertUniqueRoutes([route(base), route({ ...base, roles: ['personal'] })])).toThrow(/duplicada/);
    expect(() => assertUniqueRoutes([route(base), route({ ...base, method: 'post' })])).not.toThrow();
  });

  it('PR-21-017 · v1Routes enumera todas las rutas sin repetidos y las de salud son anónimas [S1, CP2.1]', () => {
    const routes = v1Routes(fakeCases);
    expect(() => assertUniqueRoutes(routes)).not.toThrow();
    const summary = summarizeRoutes(routes);
    expect(summary).toContainEqual({ method: 'get', path: '/salud', roles: ['anonymous'], sensitive: false, aal2: false, gate: 'standard' });
    expect(summary).toContainEqual({ method: 'get', path: '/salud/listo', roles: ['anonymous'], sensitive: false, aal2: false, gate: 'standard' });
    for (const r of summary) expect(r.roles.length).toBeGreaterThan(0);
  });
});
