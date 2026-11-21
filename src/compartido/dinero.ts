/**
 * Dinero en centavos enteros (D-18). Moneda DOP. La conversión desde y hacia `numeric(12,2)` solo ocurre en los
 * repositorios (`infraestructura/bd/dinero-pg.ts`); el resto del código trabaja con enteros.
 */
export type Centavos = number;

export const MONEDA = 'DOP';

export function esCentavos(valor: unknown): valor is Centavos {
  return typeof valor === 'number' && Number.isSafeInteger(valor);
}

function exigirCentavos(valor: number, nombre: string): void {
  if (!esCentavos(valor)) throw new RangeError(`${nombre} debe ser un número entero de centavos`);
}

/**
 * `porcentaje` % de `monto`, con aritmética entera (sin flotantes). `porcentaje` admite hasta dos decimales
 * (por ejemplo 12.5). `redondeo` decide hacia dónde va la fracción de centavo.
 */
export function porcentajeDe(monto: Centavos, porcentaje: number, redondeo: 'arriba' | 'abajo'): Centavos {
  exigirCentavos(monto, 'monto');
  if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100) {
    throw new RangeError('porcentaje debe estar entre 0 y 100');
  }
  const puntosBasicos = BigInt(Math.round(porcentaje * 100));
  const producto = BigInt(monto) * puntosBasicos;
  const divisor = 10_000n;
  let cociente = producto / divisor;
  const resto = producto % divisor;
  if (resto !== 0n) {
    // BigInt trunca hacia cero; se ajusta según el signo y el redondeo pedido.
    if (redondeo === 'arriba' && producto > 0n) cociente += 1n;
    if (redondeo === 'abajo' && producto < 0n) cociente -= 1n;
  }
  return Number(cociente);
}
