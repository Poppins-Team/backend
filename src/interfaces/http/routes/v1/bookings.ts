import type { CasosDeUso } from '../../../../application/use-cases.js';
import { bookController, getBookingController, listBookingsController } from '../../controllers/bookings/bookings-controller.js';
import { routeLimitPerIp } from '../../middlewares/limits.js';
import { route, type RouteDefinition } from '../route.js';

/** RS-12 (provisional): 30 intentos de agendar por IP cada 10 minutos. */
const BOOKING_LIMIT = 30;
const BOOKING_WINDOW_MS = 10 * 60_000;

/** Reservas del hogar (CP3.3). */
export function bookingRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({
      method: 'post', path: '/hogar/reservas', roles: ['hogar'], before: [routeLimitPerIp(BOOKING_LIMIT, BOOKING_WINDOW_MS)],
      handler: bookController(casos.bookings),
    }),
    route({ method: 'get', path: '/hogar/reservas', roles: ['hogar'], handler: listBookingsController(casos.bookings) }),
    route({ method: 'get', path: '/hogar/reservas/:id', roles: ['hogar'], handler: getBookingController(casos.bookings) }),
  ];
}
