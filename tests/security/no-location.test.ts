import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { LOCATION_FIELDS } from '../../src/interfaces/http/middlewares/no-location.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import { BATTERY_ACTORS, buildBatteryApp, concretePath, fakeCases, levelsAllowed, sampleBody, sampleHeaders, sampleQuery } from '../support/security/access-battery.js';

/**
 * RN-13 (CP5.1): la posición del personal nunca pasa por la API. La batería recorre TODAS las rutas de /api/v1 con
 * un actor que sí puede usarlas y les manda cada campo de ubicación: en el cuerpo de las que escriben y en la
 * consulta de todas. Cada intento es 400 antes de llegar al caso de uso.
 */
const cases = fakeCases();
const routes: RouteDefinition[] = v1Routes(cases);
const app = buildBatteryApp(routes, cases);
const label = (r: RouteDefinition) => `${r.method.toUpperCase()} ${r.path}`;

/** Un actor de la batería que pasa la autorización de la ruta (o ninguno si es anónima). */
const ownerOf = (r: RouteDefinition) => (r.roles.includes('anonymous') ? undefined : BATTERY_ACTORS.find((a) => r.roles.includes(a.actor.role)
  && (a.actor.role !== 'administrador' || levelsAllowed(r).includes(a.actor.level!))));

function call(r: RouteDefinition, extraBody: object | null, extraQuery: Record<string, string>) {
  const t = request(app)[r.method](`/api/v1${concretePath(r.path)}`).query({ ...sampleQuery(r), ...extraQuery });
  for (const [name, value] of Object.entries(sampleHeaders(r))) t.set(name, value);
  const owner = ownerOf(r);
  if (owner) t.set('Authorization', `Bearer ${owner.token}`);
  const body = { ...(sampleBody(r) ?? {}), ...(extraBody ?? {}) };
  return Object.keys(body).length > 0 ? t.send(body) : t;
}

describe('ninguna ruta recibe ubicaciones', () => {
  it('PR-51-013 · cada ruta que escribe responde 400 a lat, lng, ubicacion o posicion en el cuerpo, también anidados, y no llama al caso de uso [RN-13, S5, CP5.1]', async () => {
    const writes = routes.filter((r) => r.method !== 'get' && (r.roles.includes('anonymous') || ownerOf(r)));
    expect(writes.length).toBeGreaterThan(0);
    for (const r of writes) {
      for (const field of LOCATION_FIELDS) {
        const res = await call(r, { [field]: 18.47 }, {});
        expect(res.status, `${label(r)} con ${field}`).toBe(400);
        expect(res.body.error.codigo, label(r)).toBe('validation_error');
      }
      const nested = await call(r, { datosExtra: { ubicacion: { lat: 18.47, lng: -69.9 } } }, {});
      expect(nested.status, `${label(r)} anidado`).toBe(400);
    }
  });

  it('PR-51-014 · cada ruta responde 400 a un campo de ubicación en la consulta; el personal tiene sus 10 rutas (11 de la OC-1 menos POST /personal/documentos, DEC-10) y ninguna de aceptar o rechazar [RN-13, S5, CP5.1]', async () => {
    for (const r of routes.filter((x) => x.roles.includes('anonymous') || ownerOf(x))) {
      const res = await call(r, null, { lat: '18.47', lng: '-69.9' });
      expect(res.status, label(r)).toBe(400);
    }
    const staffRoutes = routes.filter((r) => r.path.startsWith('/personal'));
    expect(staffRoutes.length).toBe(10);
    expect(staffRoutes.some((r) => /aceptar|rechazar/.test(r.path))).toBe(false);
  });
});
