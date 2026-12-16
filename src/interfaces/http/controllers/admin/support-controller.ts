import type { RequestHandler } from 'express';
import type { AdminBookingService, AdminIncidentService } from '../../../../application/bookings/contract.js';
import type { ReviewModerationService, ReviewView } from '../../../../application/reviews/contract.js';
import type {
  AdminIncident, AdminSupportService, AdminTicketDetail, AdminTicketSummary, TicketMessage,
} from '../../../../application/support/contract.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import {
  assignTicketSchema, adminCancelBookingInputSchema, adminIncidentsQuerySchema, adminReviewsQuerySchema, adminTicketsQuerySchema,
  incidentStatusSchema, moderateReviewSchema, newAdminIncidentSchema, newAdminTicketSchema, reopenTicketSchema, resolveTicketSchema, ticketChangeSchema,
} from '../../schemas/admin/support.schema.js';
import { newMessageSchema } from '../../schemas/support/tickets.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;
const paging = (q: { pagina?: number | undefined; limite?: number | undefined }) => ({
  ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
});

const toMessage = (m: TicketMessage) => ({ idMensaje: m.messageId, autor: m.author, contenido: m.content, fecha: m.createdAt.toISOString() });
const toReview = (r: ReviewView) => ({
  idResena: r.reviewId, idReserva: r.bookingId, idEmpresa: r.companyId, empresa: r.companyName, calificacion: r.rating, comentario: r.comment,
  etiquetas: r.tags, estadoModeracion: r.moderation, fechaCreacion: r.createdAt.toISOString(),
  ...(r.reportReason ? { motivoReporte: r.reportReason } : {}), ...(r.reportedAt ? { fechaReporte: r.reportedAt.toISOString() } : {}),
});
const toSummary = (s: { average: number | null; total: number }) => ({ promedio: s.average, total: s.total });
const toIncident = (i: AdminIncident) => ({
  idIncidencia: i.incidentId, idReserva: i.bookingId, codigoReserva: i.bookingCode, tipo: i.type, descripcion: i.description, estado: i.state,
  fechaCreacion: i.createdAt.toISOString(), fechaResolucion: iso(i.resolvedAt),
  personal: { idPersonal: i.staffId, nombre: i.staffName }, empresa: { idEmpresa: i.companyId, nombreComercial: i.companyName },
});

const toTicketSummary = (t: AdminTicketSummary) => ({
  idTicket: t.ticketId, codigo: t.code, tipo: t.type, prioridad: t.priority, estado: t.state, idReserva: t.bookingId, slaVencimiento: iso(t.slaDue),
  fechaCreacion: t.createdAt.toISOString(), fechaActualizacion: t.updatedAt.toISOString(), abiertoPor: t.openedBy, idAdministradorAsignado: t.assignedAdminId,
  empresa: t.company ? { idEmpresa: t.company.companyId, nombreComercial: t.company.tradeName } : null,
});
const toTicket = (t: AdminTicketDetail) => ({
  ...toTicketSummary(t), idUsuario: t.householdId, idResponsable: t.managerId, resolucion: t.resolution, fechaResolucion: iso(t.resolvedAt),
  mensajes: t.messages.map(toMessage),
});

type Support = (svc: AdminSupportService) => RequestHandler;

export const listTicketsAdminController: Support = (svc) => async (req, res) => {
  const q = parseQuery(adminTicketsQuerySchema, req);
  const p = await svc.listTickets(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.prioridad ? { priority: q.prioridad } : {}), ...(q.sla ? { sla: q.sla } : {}),
    ...(q.idEmpresa ? { companyId: q.idEmpresa } : {}), ...(q.tipo ? { type: q.tipo } : {}), ...(q.abiertoPor ? { openedBy: q.abiertoPor } : {}),
    ...(q.codigo ? { code: q.codigo } : {}), ...(q.idAdministrador ? { assignedAdminId: q.idAdministrador } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.orden ? { sort: ({ fechaCreacion: 'createdAt', slaVencimiento: 'slaDue', prioridad: 'priority' } as const)[q.orden] } : {}),
    ...(q.direccion ? { direction: q.direccion } : {}), ...paging(q),
  });
  res.json({ elementos: p.items.map(toTicketSummary), pagina: p.page, limite: p.limit, total: p.total });
};

export const getTicketAdminController: Support = (svc) => async (req, res) => {
  res.json(toTicket(await svc.getTicket(getActor(res), resourceId(req))));
};

export const assignTicketController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(assignTicketSchema, req);
  res.json(toTicket(await svc.assignTicket(getActor(res), id, b.idAdministrador)));
};

export const replyTicketAdminController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(newMessageSchema, req);
  res.status(201).json(toMessage(await svc.replyTicket(getActor(res), id, b.contenido)));
};

export const resolveTicketController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(resolveTicketSchema, req);
  res.json(toTicket(await svc.resolveTicket(getActor(res), id, b.resolucion)));
};

/** BACKEND-3 G7: ticket a nombre de un hogar o de un responsable. */
export const openTicketAdminController: Support = (svc) => async (req, res) => {
  const b = parseBody(newAdminTicketSchema, req);
  const common = { type: b.tipo, priority: b.prioridad, subject: b.asunto, message: b.mensaje, ...(b.idReserva ? { bookingId: b.idReserva } : {}) };
  const owner = b.idUsuario !== undefined ? { householdId: b.idUsuario } : { managerId: b.idResponsable ?? '' };
  res.status(201).json(toTicket(await svc.openTicket(getActor(res), { ...owner, ...common }, getAdminReason(res))));
};

export const reopenTicketController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(reopenTicketSchema, req);
  res.json(toTicket(await svc.reopenTicket(getActor(res), id, getAdminReason(res))));
};

export const updateTicketAdminController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(ticketChangeSchema, req);
  const change = { ...(b.tipo ? { type: b.tipo } : {}), ...(b.prioridad ? { priority: b.prioridad } : {}) };
  res.json(toTicket(await svc.updateTicket(getActor(res), id, change, getAdminReason(res))));
};

/** BACKEND-3 G7: incidencia a nombre del personal de la reserva. */
export const createIncidentAdminController = (svc: AdminIncidentService): RequestHandler => async (req, res) => {
  const b = parseBody(newAdminIncidentSchema, req);
  res.status(201).json(toIncident(await svc.create(getActor(res), { bookingId: b.idReserva, type: b.tipo, description: b.descripcion }, getAdminReason(res))));
};

export const listIncidentsAdminController: Support = (svc) => async (req, res) => {
  const q = parseQuery(adminIncidentsQuerySchema, req);
  const p = await svc.listIncidents(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.idEmpresa ? { companyId: q.idEmpresa } : {}), ...(q.tipo ? { type: q.tipo } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.orden ? { sort: 'createdAt' as const } : {}), ...(q.direccion ? { direction: q.direccion } : {}), ...paging(q),
  });
  res.json({ elementos: p.items.map(toIncident), pagina: p.page, limite: p.limit, total: p.total });
};

export const setIncidentStateController: Support = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(incidentStatusSchema, req);
  res.json(toIncident(await svc.setIncidentState(getActor(res), id, b.estado)));
};

type Moderation = (svc: ReviewModerationService) => RequestHandler;

export const listReviewsAdminController: Moderation = (svc) => async (req, res) => {
  const q = parseQuery(adminReviewsQuerySchema, req);
  const p = await svc.list(getActor(res), {
    ...(q.estadoModeracion ? { moderation: q.estadoModeracion } : {}), ...(q.idEmpresa ? { companyId: q.idEmpresa } : {}),
    ...(q.calificacion !== undefined ? { rating: q.calificacion } : {}), ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.orden ? { sort: q.orden === 'calificacion' ? 'rating' as const : 'createdAt' as const } : {}), ...(q.direccion ? { direction: q.direccion } : {}),
    ...paging(q),
  });
  res.json({ elementos: p.items.map(toReview), pagina: p.page, limite: p.limit, total: p.total, resumen: toSummary({ ...p.summary, total: p.total }) });
};

export const moderateReviewController: Moderation = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(moderateReviewSchema, req);
  res.json(toReview(await svc.moderate(getActor(res), id, b.estado, getAdminReason(res))));
};

export const cancelBookingAdminController = (svc: AdminBookingService): RequestHandler => async (req, res) => {
  const id = resourceId(req);
  parseBody(adminCancelBookingInputSchema, req);
  const r = await svc.cancel(getActor(res), id, getAdminReason(res));
  res.json({ idReserva: r.bookingId, estado: r.state, reembolsoCentavos: r.refundCents });
};
