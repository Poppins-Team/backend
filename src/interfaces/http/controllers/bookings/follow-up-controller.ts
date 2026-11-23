import type { RequestHandler } from 'express';
import type { BookingCancellationService, CancellationView } from '../../../../application/bookings/contract.js';
import type { TrackingService } from '../../../../application/tracking/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { esquemaCancelar } from '../../schemas/bookings/follow-up.schema.js';
import { parseBody } from '../../validation.js';

const toCancellationResponse = (v: CancellationView) => ({
  estado: v.state, permitida: v.allowed, porcentaje: v.percent, montoCobradoCentavos: v.chargedCents,
  montoRetenidoCentavos: v.retainedCents, montoReembolsoCentavos: v.refundCents,
});

/** `GET /hogar/reservas/:id/seguimiento` (RF-06): estado recuperable tras una desconexión. */
export function trackingController(tracking: TrackingService): RequestHandler {
  return async (req, res) => {
    const t = await tracking.forHousehold(getActor(res), resourceId(req));
    res.json({
      idReserva: t.bookingId, estado: t.state,
      hitos: t.milestones.map((m) => ({ evento: m.event, etaMinutos: m.etaMinutes, fecha: m.at.toISOString() })),
      personal: t.staff ? { nombres: t.staff.firstNames, apellidos: t.staff.lastNames, fotoUrl: t.staff.photoUrl } : null,
      empresa: { nombreComercial: t.company.name, telefono: t.company.phone },
    });
  };
}

/** `GET /hogar/reservas/:id/cancelacion` (§7.4): vista previa de la penalidad. */
export function cancellationPreviewController(cancellations: BookingCancellationService): RequestHandler {
  return async (req, res) => {
    res.json(toCancellationResponse(await cancellations.preview(getActor(res), resourceId(req))));
  };
}

/** `POST /hogar/reservas/:id/cancelar` (D-28). */
export function cancelBookingController(cancellations: BookingCancellationService): RequestHandler {
  return async (req, res) => {
    const id = resourceId(req);
    const b = parseBody(esquemaCancelar, req);
    const result = await cancellations.cancel(getActor(res), id, { reason: b.motivo, acceptedRetainedCents: b.montoRetenidoAceptadoCentavos });
    res.json(toCancellationResponse(result));
  };
}
