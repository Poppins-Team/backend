import { describe, expect, it } from 'vitest';
import { createSlaNotices } from '../../../src/application/support/sla-notices.js';

describe('aviso de SLA por vencer (DEC-07)', () => {
  it('PR-134-012 · PB-19 · avisa una sola vez por ticket y en la misma transacción que la marca [B4]', async () => {
    const warned = new Set<string>();
    const events: string[] = [];
    const now = new Date('2026-12-10T10:00:00Z');
    let seenWindow: [Date, Date] | undefined;
    const service = createSlaNotices({
      clock: { now: () => now },
      unitOfWork: { run: async (work) => work({} as never) },
      enqueue: async (e) => { events.push(`${e.eventType}:${e.aggregateId}`); },
      tickets: {
        dueSoon: async (from, until) => { seenWindow = [from, until]; return ['t1', 't2'].filter((id) => !warned.has(id)).map((ticketId) => ({ ticketId, code: ticketId })); },
        markWarned: async (id) => { if (warned.has(id)) return false; warned.add(id); return true; },
      },
    });
    expect(await service.run()).toEqual({ notified: 2 });
    expect(seenWindow![1].getTime() - seenWindow![0].getTime()).toBe(4 * 3_600_000);
    expect(events).toEqual(['ticket_sla_por_vencer:t1', 'ticket_sla_por_vencer:t2']);
    expect(await service.run()).toEqual({ notified: 0 });
    expect(events).toHaveLength(2);
  });
});
