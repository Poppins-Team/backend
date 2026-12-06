import type { RequestHandler } from 'express';
import type { AdminBookingQueryService } from '../../../../application/bookings/contract.js';
import type { AdminBookingSummary } from '../../../../domain/bookings/repositories/admin-booking-queries.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { adminBookingsQuerySchema } from '../../schemas/admin/bookings.schema.js';
import { parseQuery } from '../../validation.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;

const toSummary = (b: AdminBookingSummary) => ({
  idReserva: b.bookingId, codigo: b.code, estado: b.state, fechaHora: b.startsAt.toISOString(), fechaCreacion: b.createdAt.toISOString(),
  idEmpresa: b.companyId, empresa: b.companyName, categoria: b.categoryName, sector: b.sector, totalCentavos: b.totalCents,
  requiereRevision: b.requiresReview, motivoRevision: b.reviewReason,
});

/** `GET /admin/reservas` (todos los niveles, CO-4). */
export const listBookingsAdminController = (svc: AdminBookingQueryService): RequestHandler => async (req, res) => {
  const q = parseQuery(adminBookingsQuerySchema, req);
  const page = await svc.list(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.idEmpresa ? { companyId: q.idEmpresa } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...(q.codigo ? { code: q.codigo } : {}),
    ...(q.idCategoria ? { categoryId: q.idCategoria } : {}), ...(q.idPersonal ? { staffId: q.idPersonal } : {}), ...(q.idUsuario ? { householdId: q.idUsuario } : {}),
    ...(q.requiereRevision ? { requiresReview: q.requiereRevision === 'true' } : {}),
    ...(q.orden ? { sort: ({ fechaHora: 'startsAt', fechaCreacion: 'createdAt', total: 'total' } as const)[q.orden] } : {}),
    ...(q.direccion ? { direction: q.direccion } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({ elementos: page.items.map(toSummary), pagina: page.page, limite: page.limit, total: page.total });
};

/** `GET /admin/reservas/:id`: el detalle completo; queda en la bitácora (CO-4). */
export const getBookingAdminController = (svc: AdminBookingQueryService): RequestHandler => async (req, res) => {
  const b = await svc.get(getActor(res), resourceId(req));
  res.json({
    ...toSummary(b),
    idHogar: b.householdId,
    direccion: { alias: b.address.alias, calle: b.address.street, sector: b.address.sector, ciudad: b.address.city, latitud: b.address.latitude, longitud: b.address.longitude },
    cantidadHabitaciones: b.rooms, notas: b.notes, motivoCancelacion: b.cancellationReason,
    desglose: {
      precioCategoriaCentavos: b.breakdown.categoryPriceCents,
      adicionales: b.breakdown.addons.map((a) => ({ nombre: a.name, precioCentavos: a.priceCents })),
      subtotalCentavos: b.breakdown.subtotalCents, itbisCentavos: b.breakdown.itbisCents, totalCentavos: b.breakdown.totalCents,
    },
    pago: b.payment ? {
      estado: b.payment.state, metodoPago: b.payment.methodType, montoCobradoCentavos: b.payment.chargedCents,
      comisionCentavos: b.payment.commissionCents, netoCentavos: b.payment.netCents, montoReembolsadoCentavos: b.payment.refundedCents,
      estadoLiquidacion: b.payment.settlementState, referencia: b.payment.reference, fechaTransaccion: iso(b.payment.transactionDate),
      intentos: b.payment.attempts.map((a) => ({ referencia: a.reference, resultado: a.result, motivo: a.reason, fecha: a.at.toISOString() })),
    } : null,
    personal: b.staff ? {
      idPersonal: b.staff.staffId, nombres: b.staff.firstNames, apellidos: b.staff.lastNames,
      fechaAsignacion: iso(b.staff.assignedAt), fechaConfirmacionRecepcion: iso(b.staff.receptionConfirmedAt),
    } : null,
    horaLlegada: iso(b.arrivedAt), horaInicio: iso(b.startedAt), horaFin: iso(b.endedAt),
    hitos: b.milestones.map((m) => ({ evento: m.event, etaMinutos: m.etaMinutes, fecha: m.at.toISOString() })),
    incidencias: b.incidents.map((i) => ({ idIncidencia: i.incidentId, tipo: i.type, estado: i.state, fechaCreacion: i.createdAt.toISOString() })),
    tickets: b.tickets.map((t) => ({ idTicket: t.ticketId, codigo: t.code, tipo: t.type, prioridad: t.priority, estado: t.state, fechaCreacion: t.createdAt.toISOString() })),
  });
};
