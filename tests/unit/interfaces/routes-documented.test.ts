import { describe, expect, it } from 'vitest';
import { DOCUMENTED_ROUTES } from '../../../src/interfaces/http/openapi/document.js';
import { v1Routes } from '../../../src/interfaces/http/routes/v1/index.js';
import { fakeCases } from '../../support/security/access-battery.js';

/** Q4: las rutas montadas y las documentadas en OpenAPI son exactamente las mismas. */
describe('rutas documentadas', () => {
  it('PR-23-001 · cada ruta de /api/v1 está en OpenAPI con el mismo método y camino, y no hay rutas documentadas que no existan [Q4]', () => {
    const mounted = v1Routes(fakeCases()).map((r) => `${r.method} ${r.path.replace(/:([A-Za-z_]+)/g, '{$1}')}`).sort();
    const documented = DOCUMENTED_ROUTES.map((r) => `${r.method} ${r.path}`).sort();
    expect(documented).toEqual(mounted);
    for (const r of DOCUMENTED_ROUTES) {
      const mountedRoute = v1Routes(fakeCases()).find((m) => m.method === r.method && m.path.replace(/:([A-Za-z_]+)/g, '{$1}') === r.path)!;
      expect(r.public, `${r.method} ${r.path}`).toBe(mountedRoute.roles.includes('anonymous'));
    }
  });

  it('PR-32-001 · toda ruta documentada con cuerpo trae un ejemplo que su propio esquema acepta (lo usan OpenAPI y la batería S3) [Q4, S3]', () => {
    for (const r of DOCUMENTED_ROUTES.filter((d) => d.body)) {
      expect(r.example, `${r.method} ${r.path}`).toBeDefined();
      expect(r.body!.safeParse(r.example).success, `${r.method} ${r.path}`).toBe(true);
    }
  });
});
