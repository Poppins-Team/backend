import type { ComparisonQueries } from '../../domain/catalog/repositories/comparison-queries.js';
import type { Clock } from '../../shared/clock.js';
import { ValidationError, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { CatalogService } from './contract.js';

const DAY_MS = 86_400_000;
const DEFAULT_RANGE_DAYS = 14;
const MAX_RANGE_DAYS = 31;
/** DC-15: cuántas empresas muestra la pantalla de inicio. */
const FEATURED_LIMIT = 6;

/** Catálogo público y comparación de empresas (CP3.1, RF-02, RF-03). */
export function createCatalogService(deps: { queries: ComparisonQueries; clock: Clock }): CatalogService {
  /** Rango de búsqueda de cupos: por defecto 14 días desde ahora, como máximo 31. */
  function range(from?: Date, to?: Date): { from: Date; to: Date } {
    const start = from ?? deps.clock.now();
    const end = to ?? new Date(start.getTime() + DEFAULT_RANGE_DAYS * DAY_MS);
    if (end.getTime() <= start.getTime() || end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) {
      throw new ValidationError('Rango de fechas inválido (máximo 31 días)', undefined, 'invalid_range');
    }
    return { from: start, to: end };
  }

  const companyNotFound = () => new NotFound('Empresa no encontrada', 'company_not_found');

  return {
    categories: () => deps.queries.categories(),
    addons: () => deps.queries.addons(),

    featured: () => deps.queries.featuredCompanies(FEATURED_LIMIT),

    async compare(householdId, input) {
      const { from, to } = range(input.from, input.to);
      const { page, limit, offset } = normalizePagination({
        ...(input.page !== undefined ? { page: input.page } : {}), ...(input.limit !== undefined ? { limit: input.limit } : {}),
      });
      const result = await deps.queries.compareCompanies({
        householdId, categoryId: input.categoryId, addressId: input.addressId, from, to,
        ...(input.maxPriceCents !== undefined ? { maxPriceCents: input.maxPriceCents } : {}),
        ...(input.minRating !== undefined ? { minRating: input.minRating } : {}),
        onlyAvailable: input.onlyAvailable, sort: input.sort, limit: limit, offset: offset,
      });
      if (!result) throw new NotFound('Dirección no encontrada', 'address_not_found');
      return { items: result.items, page: page, limit: limit, total: result.total };
    },

    async companyProfile(companyId, reviews) {
      const { page, limit, offset } = normalizePagination({
        ...(reviews.page !== undefined ? { page: reviews.page } : {}), ...(reviews.limit !== undefined ? { limit: reviews.limit } : {}),
      });
      // En paralelo (CP8.2): las reseñas de una empresa que no existe o no está certificada se descartan con el 404.
      const [profile, reviewPage] = await Promise.all([
        deps.queries.companyProfile(companyId),
        deps.queries.companyReviews(companyId, limit, offset),
      ]);
      if (!profile) throw companyNotFound();
      return { profile, reviews: { items: reviewPage.items, page, limit, total: reviewPage.total } };
    },

    async freeSlots(companyId, categoryId, from, to) {
      const r = range(from, to);
      const slots = await deps.queries.freeSlots(companyId, categoryId, r.from, r.to);
      if (!slots) throw companyNotFound();
      return slots;
    },
  };
}
