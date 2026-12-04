import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { v1Routes } from '../../../src/interfaces/http/routes/v1/index.js';
import { fakeCases } from '../../support/doubles/fake-cases.js';

/** La documentación de cierre (CP9.1) no nombra rutas ni scripts que no existen. */
const read = (file: string) => fs.readFileSync(file, 'utf8');
const routes = v1Routes(fakeCases('notFound'));
/** `/hogar/reservas/:id/pago` → expresión que acepta `{id}`, `{idReserva}` o un valor concreto en cada parámetro. */
const patterns = routes.map((r) => ({
  method: r.method.toUpperCase(),
  regex: new RegExp(`^${r.path.replace(/:[A-Za-z_]+/g, '[^/]+')}$`),
}));

/** Rutas `MÉTODO /camino` y `` `/camino` `` que nombra un documento (sin la consulta ni el prefijo /api/v1). */
function mentionedRoutes(markdown: string): { method: string | null; path: string }[] {
  const out: { method: string | null; path: string }[] = [];
  for (const m of markdown.matchAll(/\b(GET|POST|PATCH|PUT|DELETE)\s+`?((?:\/api\/v1)?\/[a-z][^\s`?)]*)/g)) {
    out.push({ method: m[1]!, path: m[2]!.replace(/^\/api\/v1/, '') });
  }
  // `…/accion` continúa la última ruta nombrada: se resuelve contra ella.
  return out.filter((r) => !r.path.includes('…'));
}

describe('documentación de cierre (CP9.1)', () => {
  it('PR-91-005 · cada ruta que nombran docs/README.md y docs/client-guide.md existe en el router con ese método, y la tabla de scripts coincide con package.json [CP9.1, Q4]', () => {
    for (const file of ['docs/README.md', 'docs/client-guide.md']) {
      const mentioned = mentionedRoutes(read(file));
      expect(mentioned.length, file).toBeGreaterThan(10);
      for (const r of mentioned) {
        const clean = r.path.replace(/\/$/, '').replace(/\{[^}]+\}/g, 'x');
        const found = patterns.some((p) => p.method === r.method && p.regex.test(clean));
        expect(found, `${file}: ${r.method} ${r.path}`).toBe(true);
      }
    }

    const scripts = Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts);
    const readme = read('docs/README.md');
    const table = readme.slice(readme.indexOf('## Scripts'), readme.indexOf('## Pruebas'));
    const documented = new Set([...table.matchAll(/npm (?:run )?([a-z:-]+)|\/ `?(?:test:)?([a-z]+)`/g)].flatMap((m) => {
      if (m[1]) return [m[1] === 'start' ? 'start' : m[1]];
      return m[2] ? [`test:${m[2]}`] : [];
    }));
    for (const s of scripts) expect(documented.has(s) || (s === 'test' && /npm test/.test(table)), `script sin documentar: ${s}`).toBe(true);
  });
});
