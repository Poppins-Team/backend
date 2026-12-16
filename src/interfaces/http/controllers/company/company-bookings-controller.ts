import type { RequestHandler } from 'express';
import type { CompanyBookingService, CompanyBookingSummary, CompanyBookingView } from '../../../../application/company_operations/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  assignSchema, cancelCompanySchema, companyBookingsQuerySchema, reassignSchema,
} from '../../schemas/company/company-bookings.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const toStaff = (s: { staffId: string; firstNames: string; lastNames: string } | null) =>
  (s ? { idPersonal: s.staffId, nombres: s.firstNames, apellidos: s.lastNames } : null);

const toSummary = (b: CompanyBookingSummary) => ({
  idReserva: b.bookingId, codigo: b.code, estado: b.state, fechaHora: b.startsAt.toISOString(), categoria: b.categoryName, sector: b.sector,
  totalCentavos: b.totalCents, personal: toStaff(b.staff), requiereRevision: b.requiresReview, motivoRevision: b.reviewReason,
});

const toView = (b: CompanyBookingView) => ({
  ...toSummary(b),
  idCategoria: b.categoryId,
  cupo: { idCupo: b.slot.slotId, inicio: b.slot.startsAt.toISOString(), fin: b.slot.endsAt.toISOString() },
  direccion: { alias: b.address.alias, calle: b.address.street, sector: b.address.sector, ciudad: b.address.city, latitud: b.address.latitude, longitud: b.address.longitude },
  cantidadHabitaciones: b.rooms, notas: b.notes,
  desglose: {
    precioCategoriaCentavos: b.breakdown.categoryPriceCents,
    adicionales: b.breakdown.addons.map((a) => ({ nombre: a.name, precioCentavos: a.priceCents })),
    subtotalCentavos: b.breakdown.subtotalCents, itbisCentavos: b.breakdown.itbisCents, totalCentavos: b.breakdown.totalCents,
  },
  pago: b.payment ? {
    estado: b.payment.state, montoCobradoCentavos: b.payment.chargedCents, comisionCentavos: b.payment.commissionCents,
    netoCentavos: b.payment.netCents, reembolsadoCentavos: b.payment.refundedCents,
  } : null,
  fechaAsignacion: b.assignedAt?.toISOString() ?? null,
  fechaConfirmacionRecepcion: b.receptionConfirmedAt?.toISOString() ?? null,
  horaLlegada: b.arrivedAt?.toISOString() ?? null,
  horaInicio: b.startedAt?.toISOString() ?? null,
  motivoCancelacion: b.cancellationReason,
  fechaCreacion: b.createdAt.toISOString(),
  fechaEnCamino: b.enRouteAt?.toISOString() ?? null,
  horaFin: b.finishedAt?.toISOString() ?? null,
  personalSugerido: b.suggestedStaff.map((s) => toStaff(s)),
});

type Handler = (svc: CompanyBookingService) => RequestHandler;

export const listCompanyBookingsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(companyBookingsQuerySchema, req);
  const page = await svc.list(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.requiereRevision ? { requiresReview: q.requiereRevision === 'true' } : {}),
    ...(q.idCategoria ? { categoryId: q.idCategoria } : {}), ...(q.idPersonal ? { staffId: q.idPersonal } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...(q.q ? { query: q.q } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    ...(q.sinPersonal !== undefined ? { unassigned: q.sinPersonal === 'true' } : {}),
  });
  res.json({ elementos: page.items.map(toSummary), pagina: page.page, limite: page.limit, total: page.total });
};

export const getCompanyBookingController: Handler = (svc) => async (req, res) => {
  res.json(toView(await svc.get(getActor(res), resourceId(req))));
};

export const assignStaffController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(assignSchema, req);
  res.json(toView(await svc.assign(getActor(res), id, b.idPersonal)));
};

export const reassignStaffController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(reassignSchema, req);
  res.json(toView(await svc.reassign(getActor(res), id, b.idPersonal, b.motivo)));
};

export const cancelCompanyBookingController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(cancelCompanySchema, req);
  res.json(toView(await svc.cancel(getActor(res), id, b.motivo)));
};
