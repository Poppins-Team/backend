import type { UseCases } from '../../../../application/use-cases.js';
import {
  cancelBookingController, cancellationPreviewController, trackingController,
} from '../../controllers/bookings/follow-up-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Seguimiento y cancelación del hogar (CP3.5). */
export function bookingFollowUpRoutes(cases: UseCases): RouteDefinition[] {
  return [
    route({ method: 'get', path: '/hogar/reservas/:id/seguimiento', roles: ['hogar'], handler: trackingController(cases.tracking) }),
    route({ method: 'get', path: '/hogar/reservas/:id/cancelacion', roles: ['hogar'], handler: cancellationPreviewController(cases.bookingCancellation) }),
    route({ method: 'post', path: '/hogar/reservas/:id/cancelar', roles: ['hogar'], sensitive: true, handler: cancelBookingController(cases.bookingCancellation) }),
  ];
}
