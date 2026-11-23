import { describe, expect, it } from 'vitest';
import { cancellationPreview } from '../../../src/domain/bookings/cancellation-policy.js';

/** Penalidad de cancelación del hogar (§7.4, D-28). */
const penalties = { confirmedPercent: 15, onTheWayPercent: 30 };

describe('política de cancelación', () => {
  it('PR-35-020 · confirmada con 100_000 cobrados retiene el 15 % (15_000) y reembolsa 85_000; en_camino retiene 30_000 [D-28]', () => {
    expect(cancellationPreview('confirmada', 100_000, penalties)).toEqual({
      allowed: true, state: 'confirmada', percent: 15, chargedCents: 100_000, retainedCents: 15_000, refundCents: 85_000,
    });
    expect(cancellationPreview('en_camino', 100_000, penalties)).toMatchObject({ percent: 30, retainedCents: 30_000, refundCents: 70_000 });
  });

  it('PR-35-021 · redondeo a favor del hogar: 333 centavos al 15 % retiene 49 (no 50) y reembolsa 284 [D-28]', () => {
    expect(cancellationPreview('confirmada', 333, penalties)).toMatchObject({ retainedCents: 49, refundCents: 284 });
  });

  it('PR-35-022 · agendada no retiene ni reembolsa; en_ejecucion y completada no se cancelan (ticket); cancelada es terminal [§7.1, RF-13]', () => {
    expect(cancellationPreview('agendada', null, penalties)).toEqual({
      allowed: true, state: 'agendada', percent: 0, chargedCents: 0, retainedCents: 0, refundCents: 0,
    });
    expect(cancellationPreview('en_ejecucion', 100_000, penalties)).toEqual({ allowed: false, state: 'en_ejecucion', reason: 'en_ejecucion' });
    expect(cancellationPreview('completada', 100_000, penalties)).toEqual({ allowed: false, state: 'completada', reason: 'en_ejecucion' });
    expect(cancellationPreview('cancelada', null, penalties)).toEqual({ allowed: false, state: 'cancelada', reason: 'terminal' });
  });
});
