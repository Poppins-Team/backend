import { describe, expect, it } from 'vitest';
import { RUTAS_DOCUMENTADAS } from '../../../src/interfaces/http/openapi/document.js';
import { v1Routes } from '../../../src/interfaces/http/routes/v1/index.js';
import { fakeCases } from '../../support/security/access-battery.js';

/** Q4: las rutas montadas y las documentadas en OpenAPI son exactamente las mismas. */
describe('rutas documentadas', () => {
  it('PR-23-001 · cada ruta de /api/v1 está en OpenAPI con el mismo método y camino, y no hay rutas documentadas que no existan [Q4]', () => {
    const mounted = v1Routes(fakeCases()).map((r) => `${r.method} ${r.path.replace(/:([A-Za-z_]+)/g, '{$1}')}`).sort();
    const documented = RUTAS_DOCUMENTADAS.map((r) => `${r.metodo} ${r.camino}`).sort();
    expect(documented).toEqual(mounted);
    for (const r of RUTAS_DOCUMENTADAS) {
      const mountedRoute = v1Routes(fakeCases()).find((m) => m.method === r.metodo && m.path.replace(/:([A-Za-z_]+)/g, '{$1}') === r.camino)!;
      expect(r.publica, `${r.metodo} ${r.camino}`).toBe(mountedRoute.roles.includes('anonymous'));
    }
  });

  it('PR-32-001 · toda ruta documentada con cuerpo trae un ejemplo que su propio esquema acepta (lo usan OpenAPI y la batería S3) [Q4, S3]', () => {
    for (const r of RUTAS_DOCUMENTADAS.filter((d) => d.cuerpo)) {
      expect(r.ejemplo, `${r.metodo} ${r.camino}`).toBeDefined();
      expect(r.cuerpo!.safeParse(r.ejemplo).success, `${r.metodo} ${r.camino}`).toBe(true);
    }
  });
});
