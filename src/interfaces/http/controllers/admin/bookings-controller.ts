import type { RequestHandler } from 'express';
import type { AdminBookingQueryService, AdminBookingService, AdminBookingView } from '../../../../application/bookings/contract.js';
import type { AdminBookingSummary } from '../../../../domain/bookings/repositories/admin-booking-queries.js';
import { ValidationError } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import {
  adminBookingsQuerySchema, assignStaffAdminSchema, bookingChangeAdminSchema, newAdminBookingSchema, rescheduleAdminSchema, resolveReviewAdminSchema,
} from '../../schemas/admin/bookings.schema.js';
import { IDEMPOTENCY_KEY } from '../../schemas/bookings/bookings.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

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
  res.json(toAdminBooking(await svc.get(getActor(res), resourceId(req))));
};

/** El detalle del administrador; BACKEND-3 G6: también la respuesta de cada escritura sobre una reserva. */
export const toAdminBooking = (b: AdminBookingView) => ({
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

// ---------------------------------------------------------------- BACKEND-3 G6: gestión de reservas

/**
 * Escrituras del administrador sobre reservas (`manage_bookings`): el motivo lo validó y quitó el middleware. Primero se
 * valida el cuerpo (400) y después se busca la reserva (404).
 */
export function adminBookingManagementController(svc: AdminBookingService) {
  /** `POST /admin/reservas` (D-2): como `POST /hogar/reservas`, exige `Idempotency-Key`. */
  const create: RequestHandler = async (req, res) => {
    const key = req.get('idempotency-key');
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new ValidationError('Falta la cabecera Idempotency-Key (8 a 100 caracteres: letras, números, - o _)', undefined, 'idempotency_key_required');
    }
    const b = parseBody(newAdminBookingSchema, req);
    const r = await svc.create(getActor(res), {
      householdId: b.idUsuario, addressId: b.idDireccion, slotId: b.idCupo, categoryId: b.idCategoria, addonIds: b.adicionales,
      ...(b.cantidadHabitaciones !== undefined ? { rooms: b.cantidadHabitaciones } : {}), ...(b.notas ? { notes: b.notas } : {}),
      paymentMethodId: b.idMetodoPago, ticketId: b.idTicket,
    }, getAdminReason(res), key);
    res.status(201).json({
      ...toAdminBooking(r.booking),
      sesionPago: { referencia: r.payment.reference, urlPago: r.payment.payUrl, expira: r.payment.expiresAt.toISOString() },
    });
  };

  const suggested: RequestHandler = async (req, res) => {
    const staff = await svc.suggestedStaff(getActor(res), resourceId(req));
    res.json({ elementos: staff.map((s) => ({ idPersonal: s.staffId, nombres: s.firstNames, apellidos: s.lastNames })) });
  };

  const assign = (mode: 'assign' | 'reassign'): RequestHandler => async (req, res) => {
    const b = parseBody(assignStaffAdminSchema, req);
    res.json(toAdminBooking(await svc[mode](getActor(res), resourceId(req), b.idPersonal, getAdminReason(res))));
  };

  const reschedule: RequestHandler = async (req, res) => {
    const b = parseBody(rescheduleAdminSchema, req);
    const r = await svc.reschedule(getActor(res), resourceId(req), { slotId: b.idCupo, ticketId: b.idTicket }, getAdminReason(res));
    res.json({ ...toAdminBooking(r), personalRetirado: r.staffUnassigned });
  };

  const resolveReview: RequestHandler = async (req, res) => {
    const b = parseBody(resolveReviewAdminSchema, req);
    const input = b.accion === 'completar'
      ? { action: 'completar' as const, endedAt: new Date(b.horaFinReal) }
      : { action: 'cancelar' as const, refundCents: b.montoReembolsoCentavos };
    const r = await svc.resolveReview(getActor(res), resourceId(req), input, getAdminReason(res));
    res.json({ ...toAdminBooking(r), reembolsoCentavos: r.refundCents });
  };

  const update: RequestHandler = async (req, res) => {
    const b = parseBody(bookingChangeAdminSchema, req);
    res.json(toAdminBooking(await svc.update(getActor(res), resourceId(req), { instructions: b.instrucciones || null }, getAdminReason(res))));
  };

  return { create, suggested, assign: assign('assign'), reassign: assign('reassign'), reschedule, resolveReview, update };
}
