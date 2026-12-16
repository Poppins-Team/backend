import { describe, expect, it } from 'vitest';
import { ADMIN_LEVELS } from '../../../src/domain/identity/roles.js';
import { DOCUMENTED_ROUTES } from '../../../src/interfaces/http/openapi/document.js';
import { v1Routes } from '../../../src/interfaces/http/routes/v1/index.js';
import { fakeCases } from '../../support/doubles/fake-cases.js';

/**
 * BACKEND-3 G9: el texto de niveles de cada ruta del administrador en el contrato (`(… ; aal2)` al final del resumen)
 * dice los mismos niveles que la ruta exige de verdad. Así el portal no lee "superadmin y operaciones" en una ruta que
 * también abren soporte y finanzas (adenda de G9 sobre GET /admin/empresas).
 */
const routes = v1Routes(fakeCases());

/** Los niveles que nombra el texto: "todos los niveles" o "los cuatro niveles" son los cuatro. */
function levelsSaid(text: string): string[] {
  if (/todos los niveles|cuatro niveles/.test(text)) return [...ADMIN_LEVELS];
  return ADMIN_LEVELS.filter((level) => text.includes(level));
}

describe('contrato: niveles del administrador', () => {
  it('PR-149-001 · G9 · cada ruta /admin documentada dice en su resumen exactamente los niveles que exige la ruta [BACKEND-3 G9]', () => {
    const admin = DOCUMENTED_ROUTES.filter((d) => d.path.startsWith('/admin'));
    expect(admin.length).toBeGreaterThan(100);
    const differences: string[] = [];
    for (const d of admin) {
      const text = /\(([^()]*); aal2\)$/.exec(d.summary)?.[1];
      const r = routes.find((x) => x.method === d.method && x.path === d.path.replace(/\{(\w+)\}/g, ':$1'));
      if (!text || !r) {
        differences.push(`${d.method} ${d.path}: ${!text ? 'sin texto de niveles' : 'sin ruta'}`);
        continue;
      }
      const real = [...(r.levels ?? ADMIN_LEVELS)].sort();
      if ([...levelsSaid(text)].sort().join() !== real.join()) differences.push(`${d.method} ${d.path}: dice "${text}", exige ${real.join(', ')}`);
    }
    expect(differences).toEqual([]);
  });

  it('PR-149-002 · G9 · GET /admin/empresas y GET /admin/empresas/{id} dicen view_companies (los cuatro niveles) [G9]', () => {
    for (const path of ['/admin/empresas', '/admin/empresas/{id}']) {
      const d = DOCUMENTED_ROUTES.find((x) => x.method === 'get' && x.path === path)!;
      expect(d.summary).toContain('(view_companies: los cuatro niveles; aal2)');
    }
  });
});
