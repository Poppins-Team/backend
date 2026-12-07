import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { CatalogService, CompareInput } from '../../src/application/catalog/contract.js';
import { createTestApp } from '../support/http/test-app.js';

/** Catálogo y comparación por HTTP con un servicio falso (sin red). */
const HOUSEHOLD_ID = '00000000-0000-4000-8000-000000000001';
const CATEGORY = '00000000-0000-4000-8000-0000000000ca';
const ADDRESS = '00000000-0000-4000-8000-0000000000d1';

function app(categories: Awaited<ReturnType<CatalogService['categories']>> = [{ categoryId: CATEGORY, name: 'Limpieza Express', description: null, code: 'express', referencePriceCents: null, referenceDurationMinutes: null }]) {
  const compareCalls: { householdId: string; input: CompareInput }[] = [];
  const catalog: CatalogService = {
    categories: async () => categories,
    addons: async () => [],
    featured: async () => [],
    compare: async (householdId, input) => {
      compareCalls.push({ householdId, input });
      return { items: [], page: input.page ?? 1, limit: input.limit ?? 20, total: 0 };
    },
    companyProfile: async () => { throw new Error('no se usa'); },
    freeSlots: async () => [],
  };
  const { app: express } = createTestApp({
    catalog,
    identity: { authenticate: async () => ({ kind: 'actor', actor: { authId: 'a', role: 'hogar', profileId: HOUSEHOLD_ID, aal: 'aal1', accountStatus: 'active' } }) },
  });
  return { express, compareCalls };
}

const compare = (a: ReturnType<typeof app>['express'], query: Record<string, string>) =>
  request(a).get('/api/v1/hogar/empresas').query({ categoria: CATEGORY, id_direccion: ADDRESS, ...query }).set('Authorization', 'Bearer aaa.hogar.zzz');

describe('catálogo por HTTP', () => {
  it('PR-31-009 · inyección en orden y en los filtros (texto SQL, valores fuera de rango, parámetros desconocidos) → 400 y el caso de uso no se llama [S6, RS-09, D-37]', async () => {
    const { express, compareCalls } = app();
    const attacks: Record<string, string>[] = [
      { orden: 'precio;drop table empresa' }, { orden: 'nombre_comercial' }, { orden: "precio' or '1'='1" },
      { categoria: "1' or '1'='1" }, { id_direccion: '../../etc/passwd' }, { precio_max: '-1' }, { precio_max: '1 or 1=1' },
      { calificacion_min: '9' }, { solo_disponibles: 'yes' }, { limite: '51' }, { pagina: '0' }, { fecha_desde: 'ayer' }, { extra: '1' },
    ];
    for (const attack of attacks) {
      const res = await compare(express, attack);
      expect(res.status, JSON.stringify(attack)).toBe(400);
      expect(res.body.error.codigo).toBe('validation_error');
    }
    expect(compareCalls).toEqual([]);
  });

  it('PR-31-011 · GET /catalogo/categorias siempre trae precioReferencialCentavos y duracionReferencialMinutos en cada elemento: el valor, o null si no hay (la app móvil los lee sin comprobar) [RF-02]', async () => {
    const { express } = app([
      { categoryId: CATEGORY, name: 'Limpieza Express', description: null, code: 'express', referencePriceCents: 250_000, referenceDurationMinutes: 120 },
      { categoryId: '00000000-0000-4000-8000-0000000000cb', name: 'Profunda', description: 'Todo', code: 'profunda', referencePriceCents: null, referenceDurationMinutes: null },
    ]);
    const res = await request(express).get('/api/v1/catalogo/categorias');
    expect(res.status).toBe(200);
    expect(res.body.elementos).toHaveLength(2);
    for (const item of res.body.elementos) {
      expect(Object.keys(item)).toEqual(expect.arrayContaining(['codigo', 'precioReferencialCentavos', 'duracionReferencialMinutos']));
    }
    expect(res.body.elementos[0]).toMatchObject({ precioReferencialCentavos: 250_000, duracionReferencialMinutos: 120 });
    expect(res.body.elementos[1]).toMatchObject({ precioReferencialCentavos: null, duracionReferencialMinutos: null });
  });

  it('PR-31-010 · el catálogo público responde sin token y la comparación pasa los parámetros normalizados al caso de uso [RF-02, P6]', async () => {
    const { express, compareCalls } = app();
    const categories = await request(express).get('/api/v1/catalogo/categorias');
    expect(categories.status).toBe(200);
    expect(categories.body.elementos[0]).toEqual({ idCategoria: CATEGORY, nombre: 'Limpieza Express', descripcion: null, codigo: 'express', precioReferencialCentavos: null, duracionReferencialMinutos: null });
    expect((await request(express).get('/api/v1/hogar/empresas').query({ categoria: CATEGORY, id_direccion: ADDRESS })).status).toBe(401);

    const res = await compare(express, { orden: 'precio', precio_max: '150000', calificacion_min: '4.5', solo_disponibles: 'true', pagina: '2', limite: '10' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ elementos: [], pagina: 2, limite: 10, total: 0 });
    expect(compareCalls).toEqual([{
      householdId: HOUSEHOLD_ID,
      input: { categoryId: CATEGORY, addressId: ADDRESS, maxPriceCents: 150_000, minRating: 4.5, onlyAvailable: true, sort: 'precio', page: 2, limit: 10 },
    }]);
    await compare(express, {});
    expect(compareCalls[1]!.input).toEqual({ categoryId: CATEGORY, addressId: ADDRESS, onlyAvailable: false, sort: 'recomendado' });
  });
});
