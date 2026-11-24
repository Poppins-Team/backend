import type { RequestHandler } from 'express';
import type { AdminBookingService } from '../../../../application/bookings/contract.js';
import type { ReviewModerationService, ReviewView } from '../../../../application/reviews/contract.js';
import type {
  AdminIncident, AdminSupportService, AdminTicketDetail, AdminTicketSummary, TicketMessage,
} from '../../../../application/support/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  esquemaAsignarTicket, esquemaCancelarReservaAdmin, esquemaConsultaIncidenciasAdmin, esquemaConsultaResenasAdmin, esquemaConsultaTicketsAdmin,
  esquemaEstadoIncidencia, esquemaModerarResena, esquemaResolverTicket,
} from '../../schemas/admin/support.schema.js';
import { esquemaNuevoMensaje } from '../../schemas/support/tickets.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;
const paging = (q: { pagina?: number | undefined; limite?: number | undefined }) => ({
  ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
});

const toTicketSummary = (t: AdminTicketSummary) => ({
  idTicket: t.ticketId, codigo: t.code, tipo: t.type, prioridad: t.priority, estado: t.state, idReserva: t.bookingId, slaVencimiento: iso(t.slaDue),
  fechaCreacion: t.createdAt.toISOString(), fechaActualizacion: t.updatedAt.toISOString(), abiertoPor: t.openedBy, idAdministradorAsignado: t.assignedAdminId,
});
const toMessage = (m: TicketMessage) => ({ idMensaje: m.messageId, autor: m.author, contenido: m.content, fecha: m.createdAt.toISOString() });
const toTicket = (t: AdminTicketDetail) => ({
  ...toTicketSummary(t), idUsuario: t.householdId, idResponsable: t.managerId, resolucion: t.resolution, fechaResolucion: iso(t.resolvedAt),
  mensajes: t.messages.map(toMessage),
});
const toReview = (r: ReviewView) => ({
  idResena: r.reviewId, idReserva: r.bookingId, idEmpresa: r.companyId, empresa: r.companyName, calificacion: r.rating, comentario: r.comment,
  etiquetas: r.tags, estadoModeracion: r.moderation, fechaCreacion: r.createdAt.toISOString(),
});
const toIncident = (i: AdminIncident) => ({
  idIncidencia: i.incidentId, idReserva: i.bookingId, codigoReserva: i.bookingCode, tipo: i.type, descripcion: i.description, estado: i.state,
  fechaCreacion: i.createdAt.toISOString(), fechaResolucion: iso(i.resolvedAt),
  personal: { idPersonal: i.staffId, nombre: i.staffName }, empresa: { idEmpresa: i.companyId, nombreComercial: i.companyName },
});

type Support = (svc: AdminSupportService) => RequestHandler;

export const listTicketsAdminController: Support = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaTicketsAdmin, req);
  const p = await svc.listTickets(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.prioridad ? { priority: q.prioridad } : {}), ...(q.sla ? { sla: q.sla } : {}), ...paging(q),
  });
  res.json({ elementos: p.items.map(toTicketSummary), pagina: p.page, limite: p.limit, total: p.total });
};

export const getTicketAdminController: Support = (svc) => async (req, res) => {
  res.json(toTicket(await svc.getTicket(getActor(res), resourceId(req))));
};

export const assignTicketController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaAsignarTicket, req);
  res.json(toTicket(await svc.assignTicket(getActor(res), id, b.idAdministrador)));
};

export const replyTicketAdminController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaNuevoMensaje, req);
  res.status(201).json(toMessage(await svc.replyTicket(getActor(res), id, b.contenido)));
};

export const resolveTicketController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaResolverTicket, req);
  res.json(toTicket(await svc.resolveTicket(getActor(res), id, b.resolucion)));
};

export const listIncidentsAdminController: Support = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaIncidenciasAdmin, req);
  const p = await svc.listIncidents(getActor(res), { ...(q.estado ? { state: q.estado } : {}), ...paging(q) });
  res.json({ elementos: p.items.map(toIncident), pagina: p.page, limite: p.limit, total: p.total });
};

export const setIncidentStateController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaEstadoIncidencia, req);
  res.json(toIncident(await svc.setIncidentState(getActor(res), id, b.estado)));
};

type Moderation = (svc: ReviewModerationService) => RequestHandler;

export const listReviewsAdminController: Moderation = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaResenasAdmin, req);
  const p = await svc.list(getActor(res), { ...(q.estadoModeracion ? { moderation: q.estadoModeracion } : {}), ...paging(q) });
  res.json({ elementos: p.items.map(toReview), pagina: p.page, limite: p.limit, total: p.total });
};

export const moderateReviewController: Moderation = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaModerarResena, req);
  res.json(toReview(await svc.moderate(getActor(res), id, b.estado)));
};

export const cancelBookingAdminController = (svc: AdminBookingService): RequestHandler => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaCancelarReservaAdmin, req);
  const r = await svc.cancel(getActor(res), id, b.motivo);
  res.json({ idReserva: r.bookingId, estado: r.state, reembolsoCentavos: r.refundCents });
};
