import { NotFound, Conflict, Forbidden, ValidationError } from '../../shared/errors.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Tickets } from '../../domain/support/repositories/tickets.js';
import type { HouseholdTicketService, OpenTicket, TicketActor, TicketOnBehalf } from './contract.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';

export interface HouseholdTicketDeps {
  tickets: Tickets;
  openTicket: OpenTicket;
  /** ¿La reserva es de este hogar? (lo arma la composición con el repositorio de reservas). */
  ownsBooking: (householdId: string, bookingId: string) => Promise<boolean>;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  /** BACKEND-3 G7: solo para abrir a nombre del hogar (bitácora y existencia del hogar). */
  audit?: RecordAudit;
  householdExists?: (householdId: string) => Promise<boolean>;
}

const isAdmin = (actor: TicketActor): actor is ActorContext => actor.role === 'administrador' && typeof actor.authId === 'string';

/** El hogar dueño del ticket: el actor, o el indicado si quien llama es un administrador (§3.1). */
function householdOf(actor: TicketActor, onBehalf: TicketOnBehalf | undefined): string {
  if (!onBehalf) {
    if (actor.role === 'administrador') throw new Forbidden('El administrador debe indicar a nombre de quién actúa', 'forbidden');
    return actor.profileId;
  }
  if (!isAdmin(actor)) throw new Forbidden('Solo un administrador actúa a nombre de otro', 'forbidden');
  return onBehalf.profileId;
}

/** Tickets del hogar (CP3.5, RF-13). La prioridad y el SLA los fija `openTicket` (D-38). */
export function createHouseholdTicketService(deps: HouseholdTicketDeps): HouseholdTicketService {
  return {
    async open(actor, input, onBehalf) {
      const householdId = householdOf(actor, onBehalf);
      // La solicitud de una categoría nueva es de las empresas (DEC-17); un hogar no la abre.
      if (input.type === 'solicitud_categoria') throw new ValidationError('Ese tipo de ticket es solo para empresas', undefined, 'ticket_type_not_allowed');
      if (onBehalf && !(await deps.householdExists?.(householdId))) throw new NotFound('Hogar no encontrado', 'household_not_found');
      // Verificar que la reserva es del hogar si se proporciona
      if (input.bookingId) {
        const owns = await deps.ownsBooking(householdId, input.bookingId);
        if (!owns) {
          throw new NotFound('Reserva no encontrada', 'booking_not_found');
        }
      }

      // En una transacción: abrir ticket, encolar evento y devolver el detalle
      return deps.unitOfWork.run(async (tx: Transaction) => {
        const { ticketId } = await deps.openTicket({
          householdId,
          type: input.type,
          ...(input.bookingId ? { bookingId: input.bookingId } : {}),
          firstMessage: input.description,
          ...(onBehalf ? { priority: onBehalf.priority, createdByAdmin: actor.profileId } : {}),
        }, tx);

        await deps.enqueue({
          eventType: 'ticket_abierto',
          aggregate: 'ticket',
          aggregateId: ticketId,
        }, tx);

        const detail = await deps.tickets.getForHousehold(householdId, ticketId, tx);
        if (!detail) throw new NotFound('Ticket no encontrado', 'ticket_not_found');
        if (onBehalf && isAdmin(actor)) {
          if (!deps.audit) throw new Error('Falta la bitácora para abrir un ticket a nombre del hogar');
          await deps.audit({
            actor, action: 'crear_ticket', entity: 'ticket_soporte', entityId: ticketId, reason: onBehalf.reason,
            newValue: JSON.stringify({ tipo: input.type, prioridad: detail.priority, idUsuario: householdId, idReserva: input.bookingId ?? null }),
          }, tx);
        }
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