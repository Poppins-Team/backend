/** `numeric(9,6)` llega de pg como texto: las coordenadas viajan como número, nulas si no hay (DC-7). */
export function toCoordinate(value: string | null): number | null {
  return value === null ? null : Number(value);
}
