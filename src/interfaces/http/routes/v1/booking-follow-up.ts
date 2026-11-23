import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  cancelBookingController, cancellationPreviewController, trackingController,
} from '../../controllers/bookings/follow-up-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Seguimiento y cancelación del hogar (CP3.5). */
export function bookingFollowUpRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({ method: 'get', path: '/hogar/reservas/:id/seguimiento', roles: ['hogar'], handler: trackingController(casos.tracking) }),
    route({ method: 'get', path: '/hogar/reservas/:id/cancelacion', roles: ['hogar'], handler: cancellationPreviewController(casos.bookingCancellation) }),
    route({ method: 'post', path: '/hogar/reservas/:id/cancelar', roles: ['hogar'], sensitive: true, handler: cancelBookingController(casos.bookingCancellation) }),
  ];
}
