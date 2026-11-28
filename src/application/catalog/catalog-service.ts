import type { ComparisonQueries } from '../../domain/catalog/repositories/comparison-queries.js';
import type { Reloj } from '../../shared/clock.js';
import { ErrorValidacion, NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { CatalogService } from './contract.js';

const DAY_MS = 86_400_000;
const DEFAULT_RANGE_DAYS = 14;
const MAX_RANGE_DAYS = 31;

/** Catálogo público y comparación de empresas (CP3.1, RF-02, RF-03). */
export function createCatalogService(deps: { queries: ComparisonQueries; clock: Reloj }): CatalogService {
  /** Rango de búsqueda de cupos: por defecto 14 días desde ahora, como máximo 31. */
  function range(from?: Date, to?: Date): { from: Date; to: Date } {
    const start = from ?? deps.clock.ahora();
    const end = to ?? new Date(start.getTime() + DEFAULT_RANGE_DAYS * DAY_MS);
    if (end.getTime() <= start.getTime() || end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) {
      throw new ErrorValidacion('Rango de fechas inválido (máximo 31 días)', undefined, 'rango_invalido');
    }
    return { from: start, to: end };
  }

  const companyNotFound = () => new NoEncontrado('Empresa no encontrada', 'empresa_no_encontrada');

  return {
    categories: () => deps.queries.categories(),
    addons: () => deps.queries.addons(),

    async compare(householdId, input) {
      const { from, to } = range(input.from, input.to);
      const { pagina, limite, desplazamiento } = normalizarPaginacion({
        ...(input.page !== undefined ? { pagina: input.page } : {}), ...(input.limit !== undefined ? { limite: input.limit } : {}),
      });
      const result = await deps.queries.compareCompanies({
        householdId, categoryId: input.categoryId, addressId: input.addressId, from, to,
        ...(input.maxPriceCents !== undefined ? { maxPriceCents: input.maxPriceCents } : {}),
        ...(input.minRating !== undefined ? { minRating: input.minRating } : {}),
        onlyAvailable: input.onlyAvailable, sort: input.sort, limit: limite, offset: desplazamiento,
      });
      if (!result) throw new NoEncontrado('Dirección no encontrada', 'direccion_no_encontrada');
      return { items: result.items, page: pagina, limit: limite, total: result.total };
    },

    async companyProfile(companyId, reviews) {
      const { pagina, limite, desplazamiento } = normalizarPaginacion({
        ...(reviews.page !== undefined ? { pagina: reviews.page } : {}), ...(reviews.limit !== undefined ? { limite: reviews.limit } : {}),
      });
      // En paralelo (CP8.2): las reseñas de una empresa que no existe o no está certificada se descartan con el 404.
      const [profile, page] = await Promise.all([
        deps.queries.companyProfile(companyId),
        deps.queries.companyReviews(companyId, limite, desplazamiento),
      ]);
      if (!profile) throw companyNotFound();
      return { profile, reviews: { items: page.items, page: pagina, limit: limite, total: page.total } };
    },

    async freeSlots(companyId, categoryId, from, to) {
      const r = range(from, to);
      const slots = await deps.queries.freeSlots(companyId, categoryId, r.from, r.to);
      if (!slots) throw companyNotFound();
      return slots;
    },
  };
}
