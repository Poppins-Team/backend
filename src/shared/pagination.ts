/** Paginación de listados (P6): 20 elementos por defecto y nunca más de 50. */
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;

export interface PageRequest {
  page?: number;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export interface NormalizedPagination {
  page: number;
  limit: number;
  offset: number;
}

/** Valores fuera de rango se corrigen al rango válido (la validación estricta de la entrada se hace con zod). */
export function normalizePagination(request: PageRequest = {}): NormalizedPagination {
  const page = Number.isInteger(request.page) && (request.page ?? 0) >= 1 ? (request.page as number) : 1;
  const requested = Number.isInteger(request.limit) && (request.limit ?? 0) >= 1 ? (request.limit as number) : DEFAULT_LIMIT;
  const limit = Math.min(requested, MAX_LIMIT);
  return { page, limit, offset: (page - 1) * limit };
}
