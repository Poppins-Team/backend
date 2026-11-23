import { NoEncontrado, Conflicto } from '../../shared/errors.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
import type { Tickets } from '../../domain/support/repositories/tickets.js';
import type { HouseholdTicketService, OpenTicket } from './contract.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';

export interface HouseholdTicketDeps {
  tickets: Tickets;
  openTicket: OpenTicket;
  /** ¿La reserva es de este hogar? (lo arma la composición con el repositorio de reservas). */
  ownsBooking: (householdId: string, bookingId: string) => Promise<boolean>;
  enqueue: EnqueueEvent;
  unitOfWork: UnidadDeTrabajo;
}

/** Tickets del hogar (CP3.5, RF-13). La prioridad y el SLA los fija `openTicket` (D-38). */
export function createHouseholdTicketService(deps: HouseholdTicketDeps): HouseholdTicketService {
  return {
    async open(actor, input) {
      // Verificar que la reserva es del hogar si se proporciona
      if (input.bookingId) {
        const owns = await deps.ownsBooking(actor.profileId, input.bookingId);
        if (!owns) {
          throw new NoEncontrado('Reserva no encontrada', 'reserva_no_encontrada');
        }
      }

      // En una transacción: abrir ticket, encolar evento y devolver el detalle
      return deps.unitOfWork.ejecutar(async (tx: Transaccion) => {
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
        if (!detail) throw new NoEncontrado('Ticket no encontrado', 'ticket_no_encontrado');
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
        throw new NoEncontrado('Ticket no encontrado', 'ticket_no_encontrado');
      }
      return ticket;
    },

    async addMessage(actor, ticketId, content) {
      // El estado se revisa dentro de la misma transacción que agrega el mensaje.
      return deps.unitOfWork.ejecutar(async (tx: Transaccion) => {
        const ticket = await deps.tickets.getForHousehold(actor.profileId, ticketId, tx);
        if (!ticket) throw new NoEncontrado('Ticket no encontrado', 'ticket_no_encontrado');
        if (ticket.state === 'resuelto') throw new Conflicto('El ticket está resuelto; abra uno nuevo', 'ticket_resuelto');
        return deps.tickets.addHouseholdMessage(ticketId, actor.profileId, content, tx);
      });
    },
  };
}