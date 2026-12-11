import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { AdminIncidents } from '../../domain/support/repositories/incidents.js';
import type { AdminTickets } from '../../domain/support/repositories/tickets.js';
import type { Clock } from '../../shared/clock.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import { SLA_WARNING_HOURS, type AdminSupportService, type AdminTicketDetail } from './contract.js';

export interface AdminSupportDeps {
  tickets: Omit<AdminTickets, 'author'>;
  incidents: AdminIncidents;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  clock: Clock;
}

const paging = (q: { page?: number; limit?: number }) =>
  normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });

/** Soporte para la administración (CP6.4). Un ticket resuelto ya no se asigna, no se responde ni se vuelve a resolver (409). */
export function createAdminSupportService(deps: AdminSupportDeps): Omit<AdminSupportService, 'openTicket' | 'reopenTicket' | 'updateTicket'> {
  const ticketNotFound = () => new NotFound('Ticket no encontrado', 'ticket_not_found');
  const resolved = () => new Conflict('El ticket ya está resuelto', 'ticket_resolved');

  async function ticket(ticketId: string): Promise<AdminTicketDetail> {
    const t = await deps.tickets.getForAdmin(ticketId);
    if (!t) throw ticketNotFound();
    return t;
  }

  return {
    async listTickets(_actor, q) {
      const page = paging(q);
      const now = deps.clock.now();
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.tickets.listForAdmin(
        filter,
        now, new Date(now.getTime() + SLA_WARNING_HOURS * 3_600_000), { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    getTicket: (_actor, ticketId) => ticket(ticketId),

    async assignTicket(actor, ticketId, adminId) {
      const assignee = adminId ?? actor.profileId;
      await deps.unitOfWork.run(async (tx) => {
        const t = await deps.tickets.lockForAdmin(ticketId, tx);
        if (!t) throw ticketNotFound();
        if (t.state === 'resuelto') throw resolved();
        await deps.tickets.assign(ticketId, assignee, tx);
        await deps.audit({ actor, action: 'asignar_ticket', entity: 'ticket_soporte', entityId: ticketId, detail: { idAdministrador: assignee } }, tx);
      });
      return ticket(ticketId);
    },

    async replyTicket(actor, ticketId, content) {
      return deps.unitOfWork.run(async (tx) => {
        const t = await deps.tickets.lockForAdmin(ticketId, tx);
        if (!t) throw ticketNotFound();
        if (t.state === 'resuelto') throw resolved();
        const message = await deps.tickets.addAdminMessage(ticketId, actor.profileId, content, tx);
        // §7.3: notifica a quien abrió el ticket (el hogar o el responsable).
        await deps.enqueue({
          eventType: 'ticket_respondido', aggregate: 'ticket', aggregateId: ticketId,
          payload: { idUsuario: t.householdId, idResponsable: t.managerId },
        }, tx);
        await deps.audit({ actor, action: 'responder_ticket', entity: 'ticket_soporte', entityId: ticketId }, tx);
        return message;
      });
    },

    async resolveTicket(actor, ticketId, resolution) {
      await deps.unitOfWork.run(async (tx) => {
        const t = await deps.tickets.lockForAdmin(ticketId, tx);
        if (!t) throw ticketNotFound();
        if (t.state === 'resuelto') throw resolved();
        await deps.tickets.resolve(ticketId, resolution, tx);
        await deps.audit({ actor, action: 'resolver_ticket', entity: 'ticket_soporte', entityId: ticketId }, tx);
      });
      return ticket(ticketId);
    },

    async listIncidents(_actor, q) {
      const page = paging(q);
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.incidents.listForAdmin(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    async setIncidentState(actor, incidentId, state) {
      await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.incidents.setState(incidentId, state, tx))) throw new NotFound('Incidencia no encontrada', 'incident_not_found');
        await deps.audit({ actor, action: 'cambiar_estado_incidencia', entity: 'incidencia', entityId: incidentId, detail: { estado: state } }, tx);
      });
      const incident = await deps.incidents.getForAdmin(incidentId);
      if (!incident) throw new NotFound('Incidencia no encontrada', 'incident_not_found');
      return incident;
    },
  };
}
