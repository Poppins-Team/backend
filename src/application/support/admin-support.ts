import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { AdminIncidents } from '../../domain/support/repositories/incidents.js';
import type { AdminTickets } from '../../domain/support/repositories/tickets.js';
import type { Reloj } from '../../shared/clock.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import { SLA_WARNING_HOURS, type AdminSupportService, type AdminTicketDetail } from './contract.js';

export interface AdminSupportDeps {
  tickets: AdminTickets;
  incidents: AdminIncidents;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
  clock: Reloj;
}

const paging = (q: { page?: number; limit?: number }) =>
  normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });

/** Soporte para la administración (CP6.4). Un ticket resuelto ya no se asigna, no se responde ni se vuelve a resolver (409). */
export function createAdminSupportService(deps: AdminSupportDeps): AdminSupportService {
  const ticketNotFound = () => new NoEncontrado('Ticket no encontrado', 'ticket_no_encontrado');
  const resolved = () => new Conflicto('El ticket ya está resuelto', 'ticket_resuelto');

  async function ticket(ticketId: string): Promise<AdminTicketDetail> {
    const t = await deps.tickets.getForAdmin(ticketId);
    if (!t) throw ticketNotFound();
    return t;
  }

  return {
    async listTickets(_actor, q) {
      const page = paging(q);
      const now = deps.clock.ahora();
      const r = await deps.tickets.listForAdmin(
        { ...(q.state ? { state: q.state } : {}), ...(q.priority ? { priority: q.priority } : {}), ...(q.sla ? { sla: q.sla } : {}) },
        now, new Date(now.getTime() + SLA_WARNING_HOURS * 3_600_000), { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    getTicket: (_actor, ticketId) => ticket(ticketId),

    async assignTicket(actor, ticketId, adminId) {
      const assignee = adminId ?? actor.profileId;
      await deps.unitOfWork.ejecutar(async (tx) => {
        const t = await deps.tickets.lockForAdmin(ticketId, tx);
        if (!t) throw ticketNotFound();
        if (t.state === 'resuelto') throw resolved();
        await deps.tickets.assign(ticketId, assignee, tx);
        await deps.audit({ actor, action: 'asignar_ticket', entity: 'ticket_soporte', entityId: ticketId, detail: { idAdministrador: assignee } }, tx);
      });
      return ticket(ticketId);
    },

    async replyTicket(actor, ticketId, content) {
      return deps.unitOfWork.ejecutar(async (tx) => {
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
      await deps.unitOfWork.ejecutar(async (tx) => {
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
      const r = await deps.incidents.listForAdmin(q.state ? { state: q.state } : {}, { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    async setIncidentState(actor, incidentId, state) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (!(await deps.incidents.setState(incidentId, state, tx))) throw new NoEncontrado('Incidencia no encontrada', 'incidencia_no_encontrada');
        await deps.audit({ actor, action: 'cambiar_estado_incidencia', entity: 'incidencia', entityId: incidentId, detail: { estado: state } }, tx);
      });
      const incident = await deps.incidents.getForAdmin(incidentId);
      if (!incident) throw new NoEncontrado('Incidencia no encontrada', 'incidencia_no_encontrada');
      return incident;
    },
  };
}
