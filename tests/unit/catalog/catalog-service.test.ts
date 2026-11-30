import { describe, expect, it } from 'vitest';
import { createCatalogService } from '../../../src/application/catalog/catalog-service.js';
import type { CompareCompaniesQuery, ComparisonQueries } from '../../../src/domain/catalog/repositories/comparison-queries.js';

/** Servicio del catálogo con un repositorio falso (CP3.1). */
const NOW = new Date('2026-12-01T12:00:00Z');
const DAY = 86_400_000;

function fakeQueries(options: { address?: boolean; company?: boolean } = {}) {
  const compareCalls: CompareCompaniesQuery[] = [];
  const slotCalls: { from: Date; to: Date }[] = [];
  const featuredLimits: number[] = [];
  const queries: ComparisonQueries = {
    categories: async () => [],
    addons: async () => [],
    featuredCompanies: async (limit) => { featuredLimits.push(limit); return []; },
    compareCompanies: async (q) => { compareCalls.push(q); return options.address === false ? null : { items: [], total: 7 }; },
    companyProfile: async () => (options.company === false ? null : {
      companyId: 'c', tradeName: 'T', description: null, logoUrl: null, rating: 0, reviewCount: 0, services: [], addons: [], zones: [],
      ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    }),
    companyReviews: async () => ({ items: [], total: 0 }),
    freeSlots: async (_c, _cat, from, to) => { slotCalls.push({ from, to }); return options.company === false ? null : []; },
  };
  return { queries, compareCalls, slotCalls, featuredLimits };
}

const service = (q: ComparisonQueries) => createCatalogService({ queries: q, clock: { now: () => NOW } });
const input = { categoryId: 'cat', addressId: 'dir', onlyAvailable: false, sort: 'recomendado' as const };

describe('servicio del catálogo', () => {
  it('PR-103-001 · las destacadas piden como máximo 6 empresas al repositorio [DC-15]', async () => {
    const f = fakeQueries();
    expect(await service(f.queries).featured()).toEqual([]);
    expect(f.featuredLimits).toEqual([6]);
  });

  it('PR-31-007 · el servicio arma el rango por defecto (14 días desde ahora), rechaza rangos invertidos o de más de 31 días y pagina con P6 [P6, RF-02]', async () => {
    const f = fakeQueries();
    const s = service(f.queries);
    expect(await s.compare('hogar', input)).toEqual({ items: [], page: 1, limit: 20, total: 7 });
    expect(f.compareCalls[0]).toMatchObject({ householdId: 'hogar', from: NOW, to: new Date(NOW.getTime() + 14 * DAY), limit: 20, offset: 0 });

    await s.compare('hogar', { ...input, page: 3, limit: 500 });
    expect(f.compareCalls[1]).toMatchObject({ limit: 50, offset: 100 });

    for (const [from, to] of [[NOW, NOW], [NOW, new Date(NOW.getTime() - DAY)], [NOW, new Date(NOW.getTime() + 32 * DAY)]] as const) {
      await expect(s.compare('hogar', { ...input, from, to })).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_range' });
      await expect(s.freeSlots('c', 'cat', from, to)).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_range' });
    }
    await s.freeSlots('c', 'cat');
    expect(f.slotCalls.at(-1)).toEqual({ from: NOW, to: new Date(NOW.getTime() + 14 * DAY) });
  });

  it('PR-31-008 · dirección ajena, empresa no certificada o sin la categoría → 404 con su código [RS-07, RF-03]', async () => {
    await expect(service(fakeQueries({ address: false }).queries).compare('hogar', input))
      .rejects.toMatchObject({ httpStatus: 404, code: 'address_not_found' });
    const noCompany = service(fakeQueries({ company: false }).queries);
    await expect(noCompany.companyProfile('c', {})).rejects.toMatchObject({ httpStatus: 404, code: 'company_not_found' });
    await expect(noCompany.freeSlots('c', 'cat')).rejects.toMatchObject({ httpStatus: 404, code: 'company_not_found' });
  });
});
