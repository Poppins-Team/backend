/**
 * Piezas comunes de las listas del administrador (ORDEN-CC-BACKEND-2, Anexo C, D-1 y D-2). Puras: sin base ni HTTP.
 */
export type SortDirection = 'asc' | 'desc';

/** Un filtro por fecha: `from` incluido, `to` excluido. */
export interface DateRange {
  from?: Date;
  to?: Date;
}

/**
 * D-2: la búsqueda de texto usa `ilike` con los comodines del cliente escapados. Un `%`, un `_` o una barra invertida del
 * texto buscado se comparan tal cual; el patrón completo se arma con `likeContains`.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

/** Fragmento SQL `<columna> ilike '%' || $n || '%' escape '\'`; el valor del parámetro sale de `escapeLike`. */
export function likeContains(expression: string, parameter: number): string {
  return `${expression} ilike '%' || $${parameter}::text || '%' escape '\\'`;
}

/** D-1: el orden sale de una lista blanca de la lista; nunca del texto de la petición. */
export function orderClause<K extends string>(
  whitelist: Readonly<Record<K, string>>, field: K | undefined, direction: SortDirection | undefined, fallback: string, tieBreaker: string,
): string {
  const dir = direction === 'asc' ? 'asc' : 'desc';
  if (field === undefined) return fallback;
  const column = whitelist[field];
  if (!column) throw new Error('orden no permitido');
  return `${column} ${dir}, ${tieBreaker}`;
}
