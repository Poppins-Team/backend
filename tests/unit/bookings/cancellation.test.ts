import { fixedSettings } from '../../support/settings.js';
import { describe, expect, it } from 'vitest';
import { createBookingCancellationService } from '../../../src/application/bookings/cancellation.js';
import { createCancellationSettlement } from '../../../src/application/payments/cancellation-settlement.js';
import type { OutboxEvent } from '../../../src/domain/audit/repositories/outbox.js';
import type { BookingState, PayableBooking } from '../../../src/domain/bookings/repositories/bookings.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';

/** Cancelación del hogar con dobles en memoria (CP3.5, D-28, §7.4). */
const actor: ActorContext = { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' };
const TX = { type: 'transaction' as const };

function setup(state: BookingState, options: { owner?: string; charged?: number | null; cancelFromReturnsNull?: boolean } = {}) {
  const booking: PayableBooking = {
    bookingId: 'r-1', householdId: options.owner ?? 'hogar-1', code: 'PP-AAAAAA', state, subtotalCents: 100_000, totalCents: 100_000, createdAt: new Date(), slotId: 'cupo-1',
  };
  const calls = { cancelFrom: [] as { from: readonly BookingState[]; reason: string }[], released: [] as string[], settled: [] as number[], events: [] as string[] };
  const charged = options.charged === undefined ? 100_000 : options.charged;
  const service = createBookingCancellationService({
    bookings: {
      payable: async (id) => (id === 'r-1' ? booking : null),
      cancelFrom: async (_id, from, reason) => {
        calls.cancelFrom.push({ from, reason });
        if (options.cancelFromReturnsNull || !from.includes(booking.state)) return null;
        booking.state = 'cancelada';
        return { slotId: booking.slotId };
      },
    },
    settlement: {
      approvedCharge: async () => (charged === null ? null : { chargedCents: charged }),
      settle: async (_id, retained) => { calls.settled.push(retained); return { refundCents: (charged ?? 0) - retained }; },
    },
    supply: { releaseSlot: async (slotId) => { calls.released.push(slotId); } },
    enqueue: async (e: OutboxEvent) => { calls.events.push(e.eventType); },
    unitOfWork: { run: (work) => work(TX) },
    settings: fixedSettings(),
  });
  return { service, booking, calls };
}

describe('cancelar como hogar', () => {
  it('PR-35-023 · confirmada con el monto aceptado correcto: cancela, libera el cupo una vez, liquida lo retenido y encola reserva_cancelada [D-28, §7.4]', async () => {
    const { service, booking, calls } = setup('confirmada');
    expect(await service.preview(actor, 'r-1')).toEqual({
      state: 'confirmada', allowed: true, percent: 15, chargedCents: 100_000, retainedCents: 15_000, refundCents: 85_000,
    });
    const result = await service.cancel(actor, 'r-1', { reason: 'Cambio de planes', acceptedRetainedCents: 15_000 });
    expect(result).toMatchObject({ state: 'cancelada', retainedCents: 15_000, refundCents: 85_000 });
    expect(booking.state).toBe('cancelada');
    expect(calls.cancelFrom).toEqual([{ from: ['agendada', 'confirmada', 'en_camino'], reason: 'Cambio de planes' }]);
    expect(calls.released).toEqual(['cupo-1']);
    expect(calls.settled).toEqual([15_000]);
    expect(calls.events).toEqual(['reserva_cancelada']);
  });

  it('PR-35-024 · un monto aceptado desactualizado → Conflicto penalidad_cambio con la vista previa nueva y no cancela, ni libera, ni liquida [D-28]', async () => {
    const { service, booking, calls } = setup('en_camino');
    await expect(service.cancel(actor, 'r-1', { reason: 'Cambio de planes', acceptedRetainedCents: 15_000 })).rejects.toMatchObject({
      httpStatus: 409, code: 'penalty_changed',
      details: { vistaPrevia: { estado: 'en_camino', porcentaje: 30, montoCobradoCentavos: 100_000, montoRetenidoCentavos: 30_000, montoReembolsoCentavos: 70_000 } },
    });
    expect(booking.state).toBe('en_camino');
    expect(calls).toEqual({ cancelFrom: [], released: [], settled: [], events: [] });
  });

  it('PR-35-025 · en_ejecucion → cancelacion_no_permitida; ya cancelada → reserva_cancelada; ajena → 404; si otra transición ganó → reserva_no_cancelable [§7.1, RS-07, RF-13]', async () => {
    await expect(setup('en_ejecucion').service.cancel(actor, 'r-1', { reason: 'x', acceptedRetainedCents: 0 }))
      .rejects.toMatchObject({ httpStatus: 409, code: 'cancellation_not_allowed' });
    await expect(setup('cancelada').service.cancel(actor, 'r-1', { reason: 'x', acceptedRetainedCents: 0 }))
      .rejects.toMatchObject({ httpStatus: 409, code: 'booking_cancelled' });
    const foreign = setup('confirmada', { owner: 'hogar-2' });
    await expect(foreign.service.cancel(actor, 'r-1', { reason: 'x', acceptedRetainedCents: 15_000 })).rejects.toMatchObject({ httpStatus: 404, code: 'booking_not_found' });
    await expect(foreign.service.preview(actor, 'r-1')).rejects.toMatchObject({ httpStatus: 404 });
    const raced = setup('confirmada', { cancelFromReturnsNull: true });
    await expect(raced.service.cancel(actor, 'r-1', { reason: 'x', acceptedRetainedCents: 15_000 })).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_cancellable' });
    expect(raced.calls.released).toEqual([]);
  });

  it('PR-35-026 · agendada se cancela sin liquidar nada: no hubo cobro [§7.1]', async () => {
    const { service, calls } = setup('agendada', { charged: null });
    expect(await service.cancel(actor, 'r-1', { reason: 'Ya no lo necesito', acceptedRetainedCents: 0 })).toMatchObject({ state: 'cancelada', retainedCents: 0, refundCents: 0 });
    expect(calls.settled).toEqual([]);
    expect(calls.released).toEqual(['cupo-1']);
  });
});

describe('liquidación de la cancelación', () => {
  function settlementSetup(rate: number | null, charged: number | null, subtotal: number | null = charged) {
    const settled: unknown[] = [];
    const events: OutboxEvent[] = [];
    const settlement = createCancellationSettlement({
      payments: {
        approvedCharge: async () => (charged === null ? null : { chargedCents: charged, subtotalCents: subtotal ?? charged }),
        commissionRate: async () => rate,
        settleCancellation: async (_id, s) => { settled.push(s); },
      },
      enqueue: async (e) => { events.push(e); },
      settings: fixedSettings(),
    });
    return { settlement, settled, events };
  }

  it('PR-101-005 · con ITBIS, la penalidad del 15 % de RD$2.478 retiene 371,70: la comisión se calcula sobre la parte del subtotal que contiene lo retenido (315 → 47,25) y el neto es el resto [DC-2, DC-3]', async () => {
    const s = settlementSetup(null, 247_800, 210_000);
    expect(await s.settlement.settle('r-1', 37_170, TX)).toEqual({ refundCents: 210_630 });
    expect(s.settled).toEqual([{ commissionCents: 4_725, netCents: 32_445, refundCents: 210_630, fullRefund: false }]);
    const full = settlementSetup(null, 247_800, 210_000);
    await full.settlement.settle('r-1', 247_800, TX);
    expect(full.settled).toEqual([{ commissionCents: 31_500, netCents: 216_300, refundCents: 0, fullRefund: false }]);
  });

  it('PR-35-027 · comisión y neto sobre lo retenido con la tasa de la empresa (10 %: 1_500 y 13_500), reembolso del resto con reembolso_requerido; sin tasa usa la comisión por defecto; sin pago aprobado no hace nada [§7.4, D-26]', async () => {
    const withRate = settlementSetup(10, 100_000);
    expect(await withRate.settlement.settle('r-1', 15_000, TX)).toEqual({ refundCents: 85_000 });
    expect(withRate.settled).toEqual([{ commissionCents: 1_500, netCents: 13_500, refundCents: 85_000, fullRefund: false }]);
    expect(withRate.events).toEqual([{ eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: 'r-1', payload: { montoCentavos: 85_000 } }]);

    const byDefault = settlementSetup(null, 100_000);
    await byDefault.settlement.settle('r-1', 30_000, TX);
    expect(byDefault.settled).toEqual([{ commissionCents: 4_500, netCents: 25_500, refundCents: 70_000, fullRefund: false }]);

    const unpaid = settlementSetup(10, null);
    expect(await unpaid.settlement.settle('r-1', 0, TX)).toEqual({ refundCents: 0 });
    expect(unpaid.settled).toEqual([]);
    expect(unpaid.events).toEqual([]);
  });
});
