import { describe, expect, it } from 'vitest';
import { createOverdueBookingsReview } from '../../../src/application/bookings/review-overdue.js';
import {
  overdueReason, type BookingLifecycle, type ReviewCandidate, type ReviewReason,
} from '../../../src/domain/bookings/repositories/booking-lifecycle.js';

const START = new Date('2026-12-10T14:00:00Z');
const at = (offsetMinutes: number): Date => new Date(START.getTime() + offsetMinutes * 60_000);
const candidate = (over: Partial<ReviewCandidate>): ReviewCandidate => ({
  bookingId: 'b1', code: 'PP-1', state: 'confirmada', startsAt: START, createdAt: new Date('2026-12-01T10:00:00Z'),
  staffId: null, receptionConfirmedAt: null, estimatedMinutes: 120, ...over,
});

describe('reservas atrasadas (DEC-06, E-04)', () => {
  it('PR-134-007 · PB-17 · overdueReason reconoce los cuatro casos y nada más [B4]', () => {
    expect(overdueReason(candidate({}), at(-24 * 60 - 1))).toBeNull();
    expect(overdueReason(candidate({}), at(-24 * 60))).toBe('sin_personal_24h');
    expect(overdueReason(candidate({ staffId: 's1' }), at(-12 * 60 - 1))).toBeNull();
    expect(overdueReason(candidate({ staffId: 's1' }), at(-12 * 60))).toBe('sin_recepcion_12h');
    expect(overdueReason(candidate({ staffId: 's1', receptionConfirmedAt: at(-13 * 60) }), at(0))).toBeNull();
    expect(overdueReason(candidate({ staffId: 's1', receptionConfirmedAt: at(-13 * 60) }), at(30))).toBe('sin_salida_30min');
    expect(overdueReason(candidate({ state: 'en_camino' }), at(120 + 180))).toBeNull();
    expect(overdueReason(candidate({ state: 'en_ejecucion' }), at(120 + 181))).toBe('excede_duracion');
    expect(overdueReason(candidate({ state: 'en_ejecucion', estimatedMinutes: null }), at(120 + 181))).toBe('excede_duracion');
  });

  it('PR-134-008 · PB-17 · marca una sola vez, no cambia el estado y avisa por evento [B4]', async () => {
    const marks = new Map<string, ReviewReason>();
    const events: Array<{ eventType: string; aggregateId: string; payload?: unknown }> = [];
    const rows = [
      candidate({ bookingId: 'a' }),
      candidate({ bookingId: 'b', staffId: 's1' }),
      candidate({ bookingId: 'c', staffId: 's1', receptionConfirmedAt: at(-13 * 60) }),
      candidate({ bookingId: 'd', state: 'en_ejecucion' }),
      candidate({ bookingId: 'e', staffId: 's1', receptionConfirmedAt: at(-13 * 60), startsAt: at(60 * 40) }),
    ];
    const lifecycle: BookingLifecycle = {
      activeOfCompany: async () => [], activeOfStaff: async () => [],
      reviewCandidates: async () => rows.filter((r) => !marks.has(r.bookingId)),
      markForReview: async (id, reason) => { if (marks.has(id)) return false; marks.set(id, reason); return true; },
    };
    let now = at(60);
    const review = createOverdueBookingsReview({
      lifecycle, clock: { now: () => now },
      unitOfWork: { run: async (work) => work({} as never) },
      enqueue: async (e) => { events.push(e); },
    });
    now = at(60 * 6);
    const first = await review.run();
    expect(first).toEqual({ reviewed: 5, marked: 4 });
    expect([...marks.entries()].sort()).toEqual([['a', 'sin_salida_30min'], ['b', 'sin_salida_30min'], ['c', 'sin_salida_30min'], ['d', 'excede_duracion']]);
    expect(rows.find((r) => r.bookingId === 'a')!.state).toBe('confirmada');
    expect(events.map((e) => e.eventType)).toEqual(Array(4).fill('reserva_requiere_revision'));
    // Segunda vuelta: ya marcadas, no se vuelve a avisar.
    expect(await review.run()).toEqual({ reviewed: 1, marked: 0 });
    expect(events).toHaveLength(4);
  });
});
