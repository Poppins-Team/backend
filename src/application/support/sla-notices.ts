import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { TicketSla } from '../../domain/support/repositories/tickets.js';
import type { Clock } from '../../shared/clock.js';
import type { EnqueueEvent } from '../audit/contract.js';
import { SLA_WARNING_HOURS, type SlaNotices } from './contract.js';

export interface SlaNoticesDeps {
  tickets: Pick<TicketSla, 'dueSoon' | 'markWarned'>;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  clock: Clock;
  /** Tickets que se revisan por vuelta. */
  batchSize?: number;
}

/**
 * `notifySlaExpiry` (DEC-07): avisa a operaciones y soporte de los tickets que vencen en las próximas 4 horas, una sola vez
 * por ticket (`fecha_aviso_sla`). El aviso y la marca van en la misma transacción: si falla el encolado, no queda marcado.
 */
export function createSlaNotices(deps: SlaNoticesDeps): SlaNotices {
  const batchSize = deps.batchSize ?? 200;
  return {
    async run() {
      const now = deps.clock.now();
      const until = new Date(now.getTime() + SLA_WARNING_HOURS * 3_600_000);
      let notified = 0;
      for (const t of await deps.tickets.dueSoon(now, until, batchSize)) {
        await deps.unitOfWork.run(async (tx) => {
          if (!(await deps.tickets.markWarned(t.ticketId, now, tx))) return;
          await deps.enqueue({ eventType: 'ticket_sla_por_vencer', aggregate: 'ticket', aggregateId: t.ticketId }, tx);
          notified += 1;
        });
      }
      return { notified };
    },
  };
}
