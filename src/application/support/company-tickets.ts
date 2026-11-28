import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Tickets } from '../../domain/support/repositories/tickets.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CompanyTicketService, OpenTicket } from './contract.js';

export interface CompanyTicketDeps {
  tickets: Tickets;
  openTicket: OpenTicket;
  /** ¿La reserva es de esta empresa? (lo arma la composición). */
  companyOwnsBooking: (companyId: string, bookingId: string) => Promise<boolean>;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
}

/** Tickets de la empresa (CP4.5). La prioridad y el SLA los fija `openTicket` (D-38). */
export function createCompanyTicketService(deps: CompanyTicketDeps): CompanyTicketService {
  const ticketNotFound = () => new NotFound('Ticket no encontrado', 'ticket_not_found');

  function ids(actor: ActorContext): { companyId: string; managerId: string } {
    if (!actor.companyId) throw new NotFound('Recurso no encontrado');
    return { companyId: actor.companyId, managerId: actor.profileId };
  }

  async function owned(companyId: string, ticketId: string, tx?: Transaction) {
    const ticket = await deps.tickets.getForCompany(companyId, ticketId, tx);
    if (!ticket) throw ticketNotFound();
    return ticket;
  }

  return {
    async open(actor, input) {
      const { companyId, managerId } = ids(actor);
      if (input.bookingId && !(await deps.companyOwnsBooking(companyId, input.bookingId))) {
        throw new NotFound('Reserva no encontrada', 'booking_not_found');
      }
      return deps.unitOfWork.run(async (tx) => {
        const { ticketId } = await deps.openTicket({
          managerId, type: input.type, firstMessage: input.description, ...(input.bookingId ? { bookingId: input.bookingId } : {}),
        }, tx);
        await deps.enqueue({ eventType: 'ticket_abierto', aggregate: 'ticket', aggregateId: ticketId }, tx);
        return owned(companyId, ticketId, tx);
      });
    },

    async list(actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const result = await deps.tickets.listForCompany(ids(actor).companyId, { limit: page.limit, offset: page.offset });
      return { ...result, page: page.page, limit: page.limit };
    },

    get: (actor, ticketId) => owned(ids(actor).companyId, ticketId),

    async addMessage(actor, ticketId, content) {
      const { companyId, managerId } = ids(actor);
      return deps.unitOfWork.run(async (tx) => {
        const ticket = await owned(companyId, ticketId, tx);
        if (ticket.state === 'resuelto') throw new Conflict('El ticket está resuelto; abra uno nuevo', 'ticket_resolved');
        return deps.tickets.addManagerMessage(ticketId, managerId, content, tx);
      });
    },
  };
}
