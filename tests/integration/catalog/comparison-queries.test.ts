import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CompanySort, CompareCompaniesQuery } from '../../../src/domain/catalog/repositories/comparison-queries.js';
import { ComparisonQueriesPg } from '../../../src/infrastructure/repositories/catalog/comparison-queries.pg.js';
import type { TestCompany, TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * Comparación de empresas contra la base real (CP3.1). La base es compartida: cada prueba usa su propia categoría,
 * así solo sus empresas pueden aparecer.
 */
let run: TestRunContext;
const queries = () => new ComparisonQueriesPg(run.pool);
const DAY = 86_400_000;

beforeAll(async () => {
  run = await startTestRun();
}, 60_000);

afterAll(async () => {
  await run.finish();
}, 120_000);

function query(household: TestHousehold, categoryId: string, extra: Partial<CompareCompaniesQuery> = {}): CompareCompaniesQuery {
  return {
    householdId: household.profileId, categoryId, addressId: household.addressId,
    from: new Date(), to: new Date(Date.now() + 14 * DAY), onlyAvailable: false, sort: 'recomendado', limit: 20, offset: 0, ...extra,
  };
}

async function company(categoryId: string, priceCents: number, options: { zone?: string; slotInRange?: boolean; rating?: number; reviews?: number } = {}): Promise<TestCompany> {
  const c = await run.factory.certifiedCompany({ zone: options.zone ?? 'Piantini' });
  await run.factory.offerService(c, categoryId, priceCents);
  if (options.slotInRange !== false) await run.factory.slot(c);
  else await run.factory.slot(c, { startsAt: new Date(Date.now() + 20 * DAY) });
  if (options.rating !== undefined) {
    // Solo filas de la prueba: fija la reputación sin pasar por reseñas.
    await run.pool.query('update public.empresa set calificacion_promedio = $2, total_resenas = $3 where id_empresa = $1',
      [c.companyId, options.rating, options.reviews ?? 0]);
  }
  return c;
}

const ids = (items: { companyId: string }[]) => items.map((i) => i.companyId);

describe('comparación de empresas', () => {
  it('PR-31-001 · compara solo empresas certificadas con servicio en la categoría y cobertura de la dirección (sin distinguir mayúsculas ni acentos); una suspendida desaparece [RF-02, D-36, §7.2]', async () => {
    const category = await run.factory.category();
    const household = await run.factory.household({ sector: 'Ensanche Naco' });
    const a = await company(category, 150_000, { zone: 'ensánche naco' });
    const b = await company(category, 150_000, { zone: 'Gazcue' });
    const c = await run.factory.certifiedCompany({ zone: 'Ensanche Naco' });
    const d = await company(category, 150_000, { zone: 'ENSANCHE NACO' });

    let result = await queries().compareCompanies(query(household, category));
    expect(ids(result!.items).sort()).toEqual([a.companyId, d.companyId].sort());
    expect(ids(result!.items)).not.toContain(b.companyId);
    expect(ids(result!.items)).not.toContain(c.companyId);

    await run.factory.setCompanyStatus(d, 'suspendida');
    result = await queries().compareCompanies(query(household, category));
    expect(ids(result!.items)).toEqual([a.companyId]);
    expect(result!.items[0]).toMatchObject({ priceCents: 150_000, durationMinutes: 120, hasAvailability: true });
    expect(result!.items[0]!.nextSlotAt).toBeInstanceOf(Date);
  }, 120_000);

  it('PR-31-002 · el orden recomendado pone primero las que tienen cupo en el rango y desempata por precio, calificación y reseñas; es estable y los otros órdenes también [D-37]', async () => {
    const category = await run.factory.category();
    const household = await run.factory.household();
    const w = await company(category, 100_000, { slotInRange: false, rating: 4.5, reviews: 3 });
    const x = await company(category, 200_000, { rating: 4.0, reviews: 8 });
    const y = await company(category, 150_000, { rating: 4.8, reviews: 5 });
    const z = await company(category, 150_000, { rating: 4.8, reviews: 10 });

    const order = async (sort: CompanySort) => ids((await queries().compareCompanies(query(household, category, { sort })))!.items);
    expect(await order('recomendado')).toEqual([z.companyId, y.companyId, x.companyId, w.companyId]);
    expect(await order('precio')).toEqual([w.companyId, z.companyId, y.companyId, x.companyId]);
    expect(await order('calificacion')).toEqual([z.companyId, y.companyId, w.companyId, x.companyId]);
    expect(await order('recomendado')).toEqual(await order('recomendado'));
  }, 120_000);

  it('PR-31-003 · filtros precio_max, calificacion_min y solo_disponibles, y paginación con total [P6, RF-02]', async () => {
    const category = await run.factory.category();
    const household = await run.factory.household();
    const cheap = await company(category, 100_000, { rating: 3.0 });
    const mid = await company(category, 150_000, { rating: 4.5 });
    const noSlot = await company(category, 120_000, { slotInRange: false, rating: 5.0 });

    const run1 = (extra: Partial<CompareCompaniesQuery>) => queries().compareCompanies(query(household, category, extra));
    expect(ids((await run1({ maxPriceCents: 120_000 }))!.items).sort()).toEqual([cheap.companyId, noSlot.companyId].sort());
    expect(ids((await run1({ minRating: 4.5 }))!.items).sort()).toEqual([mid.companyId, noSlot.companyId].sort());
    expect(ids((await run1({ onlyAvailable: true }))!.items).sort()).toEqual([cheap.companyId, mid.companyId].sort());

    const first = await run1({ limit: 2, offset: 0 });
    expect(first!.items).toHaveLength(2);
    expect(first!.total).toBe(3);
    const second = await run1({ limit: 2, offset: 2 });
    expect(second!.items).toHaveLength(1);
    expect(second!.total).toBe(3);
    expect(await run1({ limit: 2, offset: 10 })).toEqual({ items: [], total: 3 });
  }, 120_000);

  it('PR-31-004 · una dirección de otro hogar o inexistente devuelve null [RS-07]', async () => {
    const category = await run.factory.category();
    const mine = await run.factory.household();
    const other = await run.factory.household();
    expect(await queries().compareCompanies({ ...query(mine, category), addressId: other.addressId })).toBeNull();
    expect(await queries().compareCompanies({ ...query(mine, category), addressId: randomUUID() })).toBeNull();
  }, 120_000);

  it('PR-31-005 · ficha de empresa: servicios, adicionales con precio, zonas y distribución de calificaciones; las reseñas ocultas no cuentan; una empresa pendiente es null [RF-03]', async () => {
    const [catA, catB] = [await run.factory.category(), await run.factory.category()];
    const household = await run.factory.household();
    const c = await run.factory.certifiedCompany();
    await run.factory.offerService(c, catA, 150_000, 120);
    await run.factory.offerService(c, catB, 300_000, 240);
    const addon = await run.factory.addon();
    await run.factory.offerAddon(c, addon, 50_000);
    const staff = await run.factory.verifiedStaff(c);
    const slot = await run.factory.slot(c, { capacity: 5 });
    const reviews: string[] = [];
    for (const [rating, opts] of [[5, { tags: ['puntual', 'amable'], comment: 'Excelente' }], [4, {}], [1, { status: 'oculta' as const }]] as const) {
      const booking = await run.factory.booking('completada', { household, company: c, staff, slot });
      reviews.push(await run.factory.review(booking, rating, opts));
    }

    const profile = await queries().companyProfile(c.companyId);
    expect(profile).toMatchObject({ companyId: c.companyId, rating: 4.5, reviewCount: 2, zones: [{ zone: 'Piantini', province: 'Distrito Nacional' }] });
    expect(profile!.services.map((s) => [s.categoryId, s.priceCents, s.durationMinutes]).sort()).toEqual([[catA, 150_000, 120], [catB, 300_000, 240]].sort());
    expect(profile!.addons).toEqual([{ addonId: addon, name: expect.stringContaining('Adicional'), priceCents: 50_000 }]);
    expect(profile!.ratingDistribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 });

    const page = await queries().companyReviews(c.companyId, 20, 0);
    expect(page.total).toBe(2);
    expect(page.items.map((r) => r.reviewId).sort()).toEqual([reviews[0], reviews[1]].sort());
    expect(page.items.find((r) => r.reviewId === reviews[0])).toMatchObject({ rating: 5, comment: 'Excelente', tags: ['amable', 'puntual'] });

    await run.factory.setCompanyStatus(c, 'pendiente');
    expect(await queries().companyProfile(c.companyId)).toBeNull();
  }, 120_000);

  it('PR-31-006 · cupos libres: solo futuros con capacidad libre dentro del rango; empresa que no ofrece la categoría o no certificada → null [RF-04]', async () => {
    const category = await run.factory.category();
    const c = await run.factory.certifiedCompany();
    await run.factory.offerService(c, category, 150_000);
    const free = await run.factory.slot(c, { capacity: 3 });
    const full = await run.factory.slot(c, { capacity: 2, startsAt: new Date(free.startsAt.getTime() + 5 * 3_600_000) }); // M-018: sin solape
    await run.pool.query('update public.cupo set cupos_ocupados = capacidad where id_cupo = $1', [full.slotId]);
    await run.factory.slot(c, { startsAt: new Date(Date.now() + 40 * DAY) });
    const from = new Date();
    const to = new Date(Date.now() + 14 * DAY);

    const slots = await queries().freeSlots(c.companyId, category, from, to);
    expect(slots).toEqual([{ slotId: free.slotId, startsAt: free.startsAt, endsAt: expect.any(Date), freeCapacity: 3 }]);
    expect(await queries().freeSlots(c.companyId, await run.factory.category(), from, to)).toBeNull();
    await run.factory.setCompanyStatus(c, 'suspendida');
    expect(await queries().freeSlots(c.companyId, category, from, to)).toBeNull();
  }, 120_000);

  it('PR-31-011 · las categorías y los adicionales del catálogo se listan ordenados por nombre [RF-02]', async () => {
    const category = await run.factory.category();
    const addon = await run.factory.addon();
    const categories = await queries().categories();
    expect(categories.find((c) => c.categoryId === category)).toMatchObject({ referencePriceCents: null });
    const names = categories.map((c) => c.name);
    expect([...names].sort((a, b) => a.localeCompare(b, 'es'))).toEqual(names.slice().sort((a, b) => a.localeCompare(b, 'es')));
    expect((await queries().addons()).some((a) => a.addonId === addon)).toBe(true);
  }, 120_000);
});
