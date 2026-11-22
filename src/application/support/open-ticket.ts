import { TICKET_PRIORITY, type TicketPriority, type Tickets } from '../../domain/support/repositories/tickets.js';
import type { Reloj } from '../../shared/clock.js';
import type { OpenTicket } from './contract.js';

/**
 * Abre un ticket (D-38, provisional): prioridad por tipo y `sla_vencimiento` según `SLA_HORAS_*`; si la variable de
 * esa prioridad no está definida, el SLA queda nulo (es TBD en la SRS).
 */
export function createOpenTicket(deps: { tickets: Tickets; clock: Reloj; slaHours: Partial<Record<TicketPriority, number>> }): OpenTicket {
  return (input, tx) => {
    const priority = TICKET_PRIORITY[input.type];
    const hours = deps.slaHours[priority];
    const slaDue = hours === undefined ? null : new Date(deps.clock.ahora().getTime() + hours * 3_600_000);
    return deps.tickets.open({
      ...(input.householdId ? { householdId: input.householdId } : {}),
      ...(input.managerId ? { managerId: input.managerId } : {}),
      ...(input.bookingId ? { bookingId: input.bookingId } : {}),
      type: input.type, priority, slaDue, firstMessage: input.firstMessage,
    }, tx);
  };
}
