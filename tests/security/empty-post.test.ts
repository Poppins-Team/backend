import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { DOCUMENTED_ROUTES } from '../../src/interfaces/http/openapi/document.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import { BATTERY_ACTORS, buildBatteryApp, concretePath, fakeCases, levelsAllowed, sampleHeaders } from '../support/security/access-battery.js';

/**
 * PB-53 (B0): una acción POST que el contrato documenta sin cuerpo (`/confirmar`, `/leer-todas`…) acepta la petición
 * vacía y también `{}` con `Content-Type: application/json`: los clientes de la app mandan una u otra.
 */
const cases = fakeCases();
const routes: RouteDefinition[] = v1Routes(cases);
const app = buildBatteryApp(routes, cases);
const label = (r: RouteDefinition) => `${r.method.toUpperCase()} ${r.path}`;
const asOpenApi = (path: string) => path.replace(/:([A-Za-z]+)/g, '{$1}');

const ownerOf = (r: RouteDefinition) => (r.roles.includes('anonymous') ? undefined : BATTERY_ACTORS.find((a) => r.roles.includes(a.actor.role)
  && (a.actor.role !== 'administrador' || levelsAllowed(r).includes(a.actor.level!))));

describe('POST sin cuerpo', () => {
  it('PR-113-009 · PB-53 · las acciones POST sin cuerpo documentado aceptan la petición vacía y {} (nunca 400 ni 415) [BACKEND-3 PB-53]', async () => {
    const bodiless = new Set(DOCUMENTED_ROUTES.filter((d) => d.method === 'post' && !d.body && !d.files && !d.multiFiles).map((d) => d.path));
    const targets = routes.filter((r) => r.method === 'post' && bodiless.has(asOpenApi(r.path)) && (r.roles.includes('anonymous') || ownerOf(r)));
    expect(targets.length).toBeGreaterThan(10);
    for (const r of targets) {
      for (const variant of ['vacía', '{}'] as const) {
        const t = request(app).post(`/api/v1${concretePath(r.path)}`);
        for (const [name, value] of Object.entries(sampleHeaders(r))) t.set(name, value);
        const owner = ownerOf(r);
        if (owner) t.set('Authorization', `Bearer ${owner.token}`);
        const res = await (variant === '{}' ? t.set('Content-Type', 'application/json').send('{}') : t);
        expect([400, 415, 422], `${label(r)} con petición ${variant} → ${res.status} ${JSON.stringify(res.body?.error ?? '')}`).not.toContain(res.status);
        expect(res.status, `${label(r)} con petición ${variant}`).toBeLessThan(500);
      }
    }
  });
});
