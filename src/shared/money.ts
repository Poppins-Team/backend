/**
 * Dinero en centavos enteros (D-18). Moneda DOP. La conversión desde y hacia `numeric(12,2)` solo ocurre en los
 * repositorios (`infrastructure/db/money-pg.ts`); el resto del código trabaja con enteros.
 */
export type Cents = number;

export const CURRENCY = 'DOP';

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function requireCents(value: number, name: string): void {
  if (!isCents(value)) throw new RangeError(`${name} debe ser un número entero de centavos`);
}

/**
 * `porcentaje` % de `monto`, con aritmética entera (sin flotantes). `porcentaje` admite hasta dos decimales
 * (por ejemplo 12.5). `redondeo` decide hacia dónde va la fracción de centavo.
 */
export function percentOf(amount: Cents, percentage: number, rounding: 'arriba' | 'abajo'): Cents {
  requireCents(amount, 'monto');
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    throw new RangeError('porcentaje debe estar entre 0 y 100');
  }
  const basisPoints = BigInt(Math.round(percentage * 100));
  const product = BigInt(amount) * basisPoints;
  const divisor = 10_000n;
  let quotient = product / divisor;
  const rest = product % divisor;
  if (rest !== 0n) {
    // BigInt trunca hacia cero; se ajusta según el signo y el redondeo pedido.
    if (rounding === 'arriba' && product > 0n) quotient += 1n;
    if (rounding === 'abajo' && product < 0n) quotient -= 1n;
  }
  return Number(quotient);
}

/**
 * DC-2 (OC-CC-BACKEND-1): la comisión de Poppins se calcula sobre el subtotal **sin ITBIS**. Cuando solo se retiene una
 * parte del cobro (cancelación con penalidad o reembolso parcial), la base es la parte del subtotal contenida en lo
 * retenido: `retenido × subtotal / cobrado`, redondeada hacia abajo. Con todo retenido, la base es el subtotal.
 */
export function commissionOf(retainedCents: Cents, chargedCents: Cents, subtotalCents: Cents, ratePercent: number): Cents {
  requireCents(retainedCents, 'retenido');
  requireCents(chargedCents, 'cobrado');
  requireCents(subtotalCents, 'subtotal');
  if (retainedCents <= 0 || chargedCents <= 0) return 0;
  const base = retainedCents >= chargedCents
    ? subtotalCents
    : Number((BigInt(retainedCents) * BigInt(subtotalCents)) / BigInt(chargedCents));
  return percentOf(base, ratePercent, 'abajo');
}
