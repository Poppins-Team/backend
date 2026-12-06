/**
 * Normalización de sectores (B5.6, BE-013, DEC-08): "Ensanche Piantini", "ensanche  piantini" y "Piantini" son el mismo sector.
 * Minúsculas, sin acentos, espacios simples y sin el prefijo de tipo de zona. La consulta de comparación aplica el mismo
 * recorte en SQL (`norm` de comparison-queries.pg.ts); si cambia una, cambia la otra (lo vigila la prueba PB-24).
 */
export const SECTOR_PREFIX = /^(ensanche|urbanizacion|urb\.?|sector|residencial|reparto)\s+/;

export function normalizeSector(text: string): string {
  const plain = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
  return plain.replace(SECTOR_PREFIX, '').trim();
}
