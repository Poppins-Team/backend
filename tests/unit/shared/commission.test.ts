import { describe, expect, it } from 'vitest';
import { commissionOf, percentOf } from '../../../src/shared/money.js';

/** OC-1 CO-1 (DC-1, DC-2): ITBIS al 18 % y comisión sobre el subtotal sin ITBIS. */
describe('comisión sobre el subtotal', () => {
  it('PR-101-001 · el ejemplo de la orden: RD$1.800 + RD$300 → ITBIS 378 y total 2.478; con 15 % la comisión es 315 y el neto de la empresa 2.163 [DC-1, DC-2]', () => {
    const subtotal = 180_000 + 30_000;
    const itbis = percentOf(subtotal, 18, 'arriba');
    const total = subtotal + itbis;
    expect(itbis).toBe(37_800);
    expect(total).toBe(247_800);
    const commission = commissionOf(total, total, subtotal, 15);
    expect(commission).toBe(31_500);
    expect(total - commission).toBe(216_300);
  });

  it('PR-101-002 · al retener solo una parte, la base es la parte del subtotal contenida en lo retenido; con todo retenido es el subtotal; sin nada retenido es 0 [DC-2]', () => {
    // Retención del 15 % del total (37.170 de 247.800): contiene 31.500 de subtotal → comisión 4.725.
    expect(commissionOf(37_170, 247_800, 210_000, 15)).toBe(4_725);
    // Retención del 30 %: 74.340 contienen 63.000 de subtotal → comisión 9.450.
    expect(commissionOf(74_340, 247_800, 210_000, 15)).toBe(9_450);
    expect(commissionOf(247_800, 247_800, 210_000, 15)).toBe(31_500);
    expect(commissionOf(0, 247_800, 210_000, 15)).toBe(0);
    // Sin ITBIS el subtotal es el total y la regla coincide con la anterior (comisión sobre lo retenido).
    expect(commissionOf(30_000, 100_000, 100_000, 15)).toBe(4_500);
  });

  it('PR-101-003 · el redondeo de la comisión es hacia abajo y nunca supera lo retenido [DC-2]', () => {
    // 1 centavo retenido de un cobro con ITBIS: la base se trunca a 0 y la comisión es 0.
    expect(commissionOf(1, 247_800, 210_000, 15)).toBe(0);
    for (const retained of [1, 7, 999, 37_170, 123_457, 247_800]) {
      expect(commissionOf(retained, 247_800, 210_000, 100)).toBeLessThanOrEqual(retained);
    }
  });
});
