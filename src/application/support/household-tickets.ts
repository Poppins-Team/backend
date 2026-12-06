import { NotFound, Conflict, ValidationError } from '../../shared/errors.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { Tickets } from '../../domain/support/repositories/tickets.js';
import type { HouseholdTicketService, OpenTicket } from './contract.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';

export interface HouseholdTicketDeps {
  tickets: Tickets;
  openTicket: OpenTicket;
  /** ¿La reserva es de este hogar? (lo arma la composición con el repositorio de reservas). */
  ownsBooking: (householdId: string, bookingId: string) => Promise<boolean>;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
}

/** Tickets del hogar (CP3.5, RF-13). La prioridad y el SLA los fija `openTicket` (D-38). */
export function createHouseholdTicketService(deps: HouseholdTicketDeps): HouseholdTicketService {
  return {
    async open(actor, input) {
      // La solicitud de una categoría nueva es de las empresas (DEC-17); un hogar no la abre.
      if (input.type === 'solicitud_categoria') throw new ValidationError('Ese tipo de ticket es solo para empresas', undefined, 'ticket_type_not_allowed');
      // Verificar que la reserva es del hogar si se proporciona
      if (input.bookingId) {
        const owns = await deps.ownsBooking(actor.profileId, input.bookingId);
        if (!owns) {
          throw new NotFound('Reserva no encontrada', 'booking_not_found');
        }
      }

      // En una transacción: abrir ticket, encolar evento y devolver el detalle
      return deps.unitOfWork.run(async (tx: Transaction) => {
        const { ticketId } = await deps.openTicket({
          householdId: actor.profileId,
          type: input.type,
          ...(input.bookingId ? { bookingId: input.bookingId } : {}),
          firstMessage: input.description,
        }, tx);

        await deps.enqueue({
          eventType: 'ticket_abierto',
          aggregate: 'ticket',
          aggregateId: ticketId,
        }, tx);

        const detail = await deps.tickets.getForHousehold(actor.profileId, ticketId, tx);
        if (!detail) throw new NotFound('Ticket no encontrado', 'ticket_not_found');
        return detail;
      });
    },

    async list(actor, page) {
      const limit = Math.min(page?.limit ?? 20, 50);
      const pageNum = page?.page ?? 1;
      const offset = (pageNum - 1) * limit;

      const result = await deps.tickets.listForHousehold(actor.profileId, { limit, offset });

      return {
        items: result.items,
        total: result.total,
        page: pageNum,
        limit,
      };
    },

    async get(actor, ticketId) {
      const ticket = await deps.tickets.getForHousehold(actor.profileId, ticketId);
      if (!ticket) {
        throw new NotFound('Ticket no encontrado', 'ticket_not_found');
      }
      return ticket;
    },

    async addMessage(actor, ticketId, content) {
      // El estado se revisa dentro de la misma transacción que agrega el mensaje.
      return deps.unitOfWork.run(async (tx: Transaction) => {
        const ticket = await deps.tickets.getForHousehold(actor.profileId, ticketId, tx);
        if (!ticket) throw new NotFound('Ticket no encontrado', 'ticket_not_found');
        if (ticket.state === 'resuelto') throw new Conflict('El ticket está resuelto; abra uno nuevo', 'ticket_resolved');
        return deps.tickets.addHouseholdMessage(ticketId, actor.profileId, content, tx);
      });
    },
  };
}