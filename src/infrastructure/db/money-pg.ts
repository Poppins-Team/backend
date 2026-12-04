import { isCents, type Cents } from '../../shared/money.js';

/**
 * Conversión exacta entre `numeric(12,2)` (pg lo devuelve como texto) y centavos enteros (D-18). Sin flotantes.
 */
const NUMERIC_FORMAT = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

export function numericToCents(value: string): Cents;
export function numericToCents(value: string | null): Cents | null;
export function numericToCents(value: string | null): Cents | null {
  if (value === null) return null;
  const m = NUMERIC_FORMAT.exec(value.trim());
  if (!m) throw new RangeError('Valor numeric con formato inesperado');
  const [, sign, integers = '0', decimals = ''] = m;
  const cents = Number(integers) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new RangeError('Monto fuera de rango');
  return sign === '-' ? -cents : cents;
}

export function centsToNumeric(cents: Cents): string;
export function centsToNumeric(cents: Cents | null): string | null;
export function centsToNumeric(cents: Cents | null): string | null {
  if (cents === null) return null;
  if (!isCents(cents)) throw new RangeError('Los centavos deben ser un entero');
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  const integers = Math.floor(absolute / 100);
  const decimals = String(absolute % 100).padStart(2, '0');
  return `${sign}${integers}.${decimals}`;
}
