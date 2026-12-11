import type { SettingsProvider } from '../administration/contract.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { AdminTicketChanges, AdminTickets } from '../../domain/support/repositories/tickets.js';
import { Conflict, NotFound, ValidationError } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { AdminSupportService, AdminTicketDetail, CompanyTicketService, HouseholdTicketService } from './contract.js';

export interface AdminTicketManagementDeps {
  householdTickets: Pick<HouseholdTicketService, 'open'>;
  companyTickets: Pick<CompanyTicketService, 'open'>;
  tickets: Pick<AdminTickets, 'getForAdmin' | 'lockForAdmin'>;
  changes: AdminTicketChanges;
  settings: SettingsProvider;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
}

/** El asunto no tiene columna en `ticket_soporte`: abre el primer mensaje, separado por una línea en blanco. */
export const firstMessageOf = (subject: string, message: string): string => `${subject}\n\n${message}`;

/**
 * BACKEND-3 G7: el administrador abre tickets a nombre de un hogar o de un responsable (con los casos de uso de ellos,
 * §3.1), reabre los resueltos y cambia tipo y prioridad, que recalcula el SLA. Todo con motivo en la bitácora.
 */
export function createAdminTicketManagementService(
  deps: AdminTicketManagementDeps,
): Pick<AdminSupportService, 'openTicket' | 'reopenTicket' | 'updateTicket'> {
  const ticketNotFound = () => new NotFound('Ticket no encontrado', 'ticket_not_found');

  async function ticket(ticketId: string): Promise<AdminTicketDetail> {
    const t = await deps.tickets.getForAdmin(ticketId);
    if (!t) throw ticketNotFound();
    return t;
  }

  return {
    async openTicket(actor, input, reason) {
      const onBehalf = (profileId: string) => ({ profileId, reason, priority: input.priority });
      const open = { type: input.type, description: firstMessageOf(input.subject, input.message), ...(input.bookingId ? { bookingId: input.bookingId } : {}) };
      const opened = input.householdId !== undefined
        ? await deps.householdTickets.open(actor, open, onBehalf(input.householdId))
        : await deps.companyTickets.open(actor, open, onBehalf(input.managerId));
      return ticket(opened.ticketId);
    },

    async reopenTicket(actor, ticketId, reason) {
      await deps.unitOfWork.run(async (tx) => {
        const locked = await deps.tickets.lockForAdmin(ticketId, tx);
        if (!locked) throw ticketNotFound();
        if (locked.state !== 'resuelto') throw new Conflict('Solo se reabre un ticket resuelto', 'ticket_not_resolved');
        const before = await deps.tickets.getForAdmin(ticketId, tx);
        await deps.changes.reopen(ticketId, tx);
        const after = await deps.tickets.getForAdmin(ticketId, tx);
        await deps.audit({
          actor, action: 'reabrir_ticket', entity: 'ticket_soporte', entityId: ticketId, reason,
          previousValue: JSON.stringify({ estado: 'resuelto', resolucion: before?.resolution ?? null }),
          newValue: JSON.stringify({ estado: after?.state ?? null }),
        }, tx);
      });
      return ticket(ticketId);
    },

    async updateTicket(actor, ticketId, change, reason) {
      await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.tickets.lockForAdmin(ticketId, tx))) throw ticketNotFound();
        const t = await deps.tickets.getForAdmin(ticketId, tx);
        if (!t) throw ticketNotFound();
        if (t.state === 'resuelto') throw new Conflict('El ticket ya está resuelto', 'ticket_resolved');
        const type = change.type ?? t.type;
        // DEC-17: la solicitud de una categoría nueva es solo de las empresas.
        if (type === 'solicitud_categoria' && t.householdId) {
          throw new ValidationError('Ese tipo de ticket es solo para empresas', undefined, 'ticket_type_not_allowed');
        }
        const priority = change.priority ?? t.priority;
        const hours = (await deps.settings.current()).slaHours[priority];
        await deps.changes.reclassify(ticketId, { type, priority, slaHours: hours ?? null }, tx);
        const after = await deps.tickets.getForAdmin(ticketId, tx);
        await deps.audit({
          actor, action: 'editar_ticket', entity: 'ticket_soporte', entityId: ticketId, reason,
          previousValue: JSON.stringify({ tipo: t.type, prioridad: t.priority, slaVencimiento: t.slaDue?.toISOString() ?? null }),
          newValue: JSON.stringify({ tipo: type, prioridad: priority, slaVencimiento: after?.slaDue?.toISOString() ?? null }),
        }, tx);
      });
      return ticket(ticketId);
    },
  };
}
