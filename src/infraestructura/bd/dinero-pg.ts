import { esCentavos, type Centavos } from '../../compartido/dinero.js';

/**
 * Conversión exacta entre `numeric(12,2)` (pg lo devuelve como texto) y centavos enteros (D-18). Sin flotantes.
 */
const FORMATO_NUMERIC = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

export function numericACentavos(valor: string): Centavos;
export function numericACentavos(valor: string | null): Centavos | null;
export function numericACentavos(valor: string | null): Centavos | null {
  if (valor === null) return null;
  const m = FORMATO_NUMERIC.exec(valor.trim());
  if (!m) throw new RangeError('Valor numeric con formato inesperado');
  const [, signo, enteros = '0', decimales = ''] = m;
  const centavos = Number(enteros) * 100 + Number(decimales.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos)) throw new RangeError('Monto fuera de rango');
  return signo === '-' ? -centavos : centavos;
}

export function centavosANumeric(centavos: Centavos): string;
export function centavosANumeric(centavos: Centavos | null): string | null;
export function centavosANumeric(centavos: Centavos | null): string | null {
  if (centavos === null) return null;
  if (!esCentavos(centavos)) throw new RangeError('Los centavos deben ser un entero');
  const signo = centavos < 0 ? '-' : '';
  const absoluto = Math.abs(centavos);
  const enteros = Math.floor(absoluto / 100);
  const decimales = String(absoluto % 100).padStart(2, '0');
  return `${signo}${enteros}.${decimales}`;
}
