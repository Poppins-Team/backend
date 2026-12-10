/**
 * Normalización de sectores en SQL (B5.6, D-36): la misma de `src/shared/sector.ts` (minúsculas, sin acentos, espacios
 * simples, sin el prefijo de tipo de zona), sin depender de la extensión unaccent. La usan la comparación y el
 * catálogo de sectores; si cambia una, cambia la otra (lo vigila la prueba PB-24).
 */
export const normalizedSectorSql = (column: string): string =>
  `btrim(regexp_replace(regexp_replace(translate(lower(${column}), 'áéíóúüñ', 'aeiouun'), '\\s+', ' ', 'g'), '^\\s*(ensanche|urbanizacion|urb\\.?|sector|residencial|reparto)\\s+', ''))`;
