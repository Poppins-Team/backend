import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Tickets } from '../../domain/support/repositories/tickets.js';
import { ticketTypesMatching } from '../../domain/support/ticket-type-labels.js';
import { Conflict, Forbidden, NotFound } from '../../shared/errors.js';
import { escapeLike } from '../../shared/list-query.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CompanyTicketService, OpenTicket, TicketOnBehalf } from './contract.js';

export interface CompanyTicketDeps {
  tickets: Tickets;
  openTicket: OpenTicket;
  /** ¿La reserva es de esta empresa? (lo arma la composición). */
  companyOwnsBooking: (companyId: string, bookingId: string) => Promise<boolean>;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  /** BACKEND-3 G7: solo para abrir a nombre de un responsable (bitácora y empresa del responsable; null si no existe). */
  audit?: RecordAudit;
  managerCompany?: (managerId: string) => Promise<string | null>;
}

/** Tickets de la empresa (CP4.5). La prioridad y el SLA los fija `openTicket` (D-38). */
export function createCompanyTicketService(deps: CompanyTicketDeps): CompanyTicketService {
  const ticketNotFound = () => new NotFound('Ticket no encontrado', 'ticket_not_found');

  function ids(actor: ActorContext): { companyId: string; managerId: string } {
    if (actor.role === 'administrador') throw new Forbidden('El administrador debe indicar a nombre de quién actúa', 'forbidden');
    if (!actor.companyId) throw new NotFound('Recurso no encontrado');
    return { companyId: actor.companyId, managerId: actor.profileId };
  }

  /** BACKEND-3 G7 (§3.1): el responsable a cuyo nombre abre el administrador, con su empresa; si no existe, 404. */
  async function onBehalfIds(actor: ActorContext, onBehalf: TicketOnBehalf): Promise<{ companyId: string; managerId: string }> {
    if (actor.role !== 'administrador') throw new Forbidden('Solo un administrador actúa a nombre de otro', 'forbidden');
    const companyId = await deps.managerCompany?.(onBehalf.profileId);
    if (!companyId) throw new NotFound('Responsable no encontrado', 'manager_not_found');
    return { companyId, managerId: onBehalf.profileId };
  }

  async function owned(companyId: string, ticketId: string, tx?: Transaction) {
    const ticket = await deps.tickets.getForCompany(companyId, ticketId, tx);
    if (!ticket) throw ticketNotFound();
    return ticket;
  }

  return {
    async open(actor, input, onBehalf) {
      const { companyId, managerId } = onBehalf ? await onBehalfIds(actor, onBehalf) : ids(actor);
      if (input.bookingId && !(await deps.companyOwnsBooking(companyId, input.bookingId))) {
        throw new NotFound('Reserva no encontrada', 'booking_not_found');
      }
      return deps.unitOfWork.run(async (tx) => {
        const { ticketId } = await deps.openTicket({
          managerId, type: input.type, firstMessage: input.description, ...(input.bookingId ? { bookingId: input.bookingId } : {}),
          ...(onBehalf ? { priority: onBehalf.priority, createdByAdmin: actor.profileId } : {}),
        }, tx);
        await deps.enqueue({ eventType: 'ticket_abierto', aggregate: 'ticket', aggregateId: ticketId }, tx);
        const detail = await owned(companyId, ticketId, tx);
        if (onBehalf) {
          if (!deps.audit) throw new Error('Falta la bitácora para abrir un ticket a nombre de un responsable');
          await deps.audit({
            actor, action: 'crear_ticket', entity: 'ticket_soporte', entityId: ticketId, reason: onBehalf.reason,
            newValue: JSON.stringify({ tipo: input.type, prioridad: detail.priority, idResponsable: managerId, idEmpresa: companyId, idReserva: input.bookingId ?? null }),
          }, tx);
        }
        return detail;
      });
    },

    async list(actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      // El nombre legible del tipo se resuelve aquí (no en SQL): el repositorio solo recibe el código escapado y los tipos que coinciden.
      const filter = {
        ...(q.state ? { state: q.state } : {}),
        ...(q.query ? { codeLike: escapeLike(q.query), types: ticketTypesMatching(q.query) } : {}),
      };
      const result = await deps.tickets.listForCompany(ids(actor).companyId, filter, { limit: page.limit, offset: page.offset });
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
