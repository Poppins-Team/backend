import { describe, expect, it } from 'vitest';
import { isSettleable, settlementTotalCents } from '../../../src/domain/payments/settlement.js';

describe('liquidación · reglas compartidas', () => {
  it('PR-123-021 · isSettleable exige pago aprobado, reserva completada y liquidación por_liquidar (cada condición por separado) [BE-014]', () => {
    const ok = { state: 'aprobado', bookingState: 'completada', settlementState: 'por_liquidar' };
    expect(isSettleable(ok)).toBe(true);
    expect(isSettleable({ ...ok, state: 'reembolsado' })).toBe(false);
    expect(isSettleable({ ...ok, state: 'rechazado' })).toBe(false);
    expect(isSettleable({ ...ok, bookingState: 'confirmada' })).toBe(false);
    expect(isSettleable({ ...ok, bookingState: 'cancelada' })).toBe(false);
    expect(isSettleable({ ...ok, settlementState: 'liquidada' })).toBe(false);
  });

  it('PR-123-022 · settlementTotalCents = pagos − cargos + abonos, puede ser negativo y 0 si no hay nada [BE-014]', () => {
    expect(settlementTotalCents(100_000, 0, 0)).toBe(100_000);
    expect(settlementTotalCents(100_000, 7_000, 3_000)).toBe(96_000);
    expect(settlementTotalCents(100_000, 150_000, 0)).toBe(-50_000);
    expect(settlementTotalCents(0, 3_000, 0)).toBe(-3_000);
    expect(settlementTotalCents(0, 0, 0)).toBe(0);
  });
});
