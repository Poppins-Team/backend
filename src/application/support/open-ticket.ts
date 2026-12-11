import type { SettingsProvider } from '../administration/contract.js';
import { TICKET_PRIORITY, type Tickets } from '../../domain/support/repositories/tickets.js';
import type { Clock } from '../../shared/clock.js';
import type { OpenTicket } from './contract.js';

/**
 * Abre un ticket (D-38, provisional): prioridad por tipo y `sla_vencimiento` según los parámetros generales (`sla_horas_*`);
 * si el de esa prioridad no está definido, el SLA queda nulo (es TBD en la SRS).
 */
export function createOpenTicket(deps: { tickets: Tickets; clock: Clock; settings: SettingsProvider }): OpenTicket {
  return async (input, tx) => {
    // BACKEND-3 G7: el administrador que abre el ticket a nombre de otro elige la prioridad.
    const priority = input.priority ?? TICKET_PRIORITY[input.type];
    const hours = (await deps.settings.current()).slaHours[priority];
    const slaDue = hours === undefined ? null : new Date(deps.clock.now().getTime() + hours * 3_600_000);
    return deps.tickets.open({
      ...(input.householdId ? { householdId: input.householdId } : {}),
      ...(input.managerId ? { managerId: input.managerId } : {}),
      ...(input.bookingId ? { bookingId: input.bookingId } : {}),
      type: input.type, priority, slaDue, firstMessage: input.firstMessage,
      ...(input.createdByAdmin ? { createdByAdmin: input.createdByAdmin } : {}),
    }, tx);
  };
}
