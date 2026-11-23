import type { RequestHandler } from 'express';
import type { BookingDetail, BookingService, BookingSummary } from '../../../../application/bookings/contract.js';
import { ErrorValidacion } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { esquemaConsultaReservas, esquemaNuevaReserva, IDEMPOTENCY_KEY } from '../../schemas/bookings/bookings.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const toSummary = (b: BookingSummary) => ({
  idReserva: b.bookingId, codigo: b.code, estado: b.state,
  empresa: { idEmpresa: b.companyId, nombreComercial: b.companyName },
  categoria: { idCategoria: b.categoryId, nombre: b.categoryName },
  fechaHora: b.startsAt.toISOString(), totalCentavos: b.totalCents, fechaCreacion: b.createdAt.toISOString(),
});

export const toBookingResponse = (b: BookingDetail, expiresAt: Date | null) => ({
  ...toSummary(b),
  idCupo: b.slotId,
  direccion: { alias: b.address.alias, calle: b.address.street, sector: b.address.sector, ciudad: b.address.city },
  cantidadHabitaciones: b.rooms, notas: b.notes,
  desglose: {
    precioCategoriaCentavos: b.categoryPriceCents,
    adicionales: b.addons.map((a) => ({ idServicioAdicional: a.addonId, nombre: a.name, precioCentavos: a.priceCents })),
    subtotalAdicionalesCentavos: b.addonsSubtotalCents, subtotalCentavos: b.subtotalCents, itbisCentavos: b.itbisCents, totalCentavos: b.totalCents,
  },
  venceEn: expiresAt?.toISOString() ?? null,
  motivoCancelacion: b.cancellationReason,
});

/** `POST /hogar/reservas` (RF-04): un reenvío con la misma `Idempotency-Key` devuelve el mismo resultado. */
export function bookController(bookings: BookingService): RequestHandler {
  return async (req, res) => {
    const key = req.get('idempotency-key');
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new ErrorValidacion('Falta la cabecera Idempotency-Key (8 a 100 caracteres: letras, números, - o _)', undefined, 'idempotency_key_requerida');
    }
    const b = parseBody(esquemaNuevaReserva, req);
    const result = await bookings.book(getActor(res), {
      companyId: b.idEmpresa, categoryId: b.idCategoria, slotId: b.idCupo, addressId: b.idDireccion, addonIds: b.adicionales,
      ...(b.cantidadHabitaciones !== undefined ? { rooms: b.cantidadHabitaciones } : {}), ...(b.notas ? { notes: b.notas } : {}),
    }, key);
    if (result.replayed) res.set('Idempotent-Replayed', 'true');
    res.status(201).json(toBookingResponse(result.booking, result.expiresAt));
  };
}

export function listBookingsController(bookings: BookingService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(esquemaConsultaReservas, req);
    const page = await bookings.list(getActor(res), {
      ...(q.estado ? { state: q.estado } : {}), ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    res.json({ elementos: page.items.map(toSummary), pagina: page.page, limite: page.limit, total: page.total });
  };
}

export function getBookingController(bookings: BookingService): RequestHandler {
  return async (req, res) => {
    const { booking, expiresAt } = await bookings.get(getActor(res), resourceId(req));
    res.json(toBookingResponse(booking, expiresAt));
  };
}
