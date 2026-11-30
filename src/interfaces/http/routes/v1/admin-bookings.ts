import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import { getBookingAdminController, listBookingsAdminController } from '../../controllers/admin/bookings-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Administración: consulta de reservas (CO-4, §1.4.5.4). Todos los niveles; cancelar sigue en admin-support. */
export function adminBookingRoutes(cases: UseCases): RouteDefinition[] {
  const roles = ['administrador'] as const;
  const levels = levelsFor('view_bookings');
  const svc = cases.admin.bookingQueries;
  return [
    route({ method: 'get', path: '/admin/reservas', roles, levels, aal2: true, handler: listBookingsAdminController(svc) }),
    route({ method: 'get', path: '/admin/reservas/:id', roles, levels, aal2: true, handler: getBookingAdminController(svc) }),
  ];
}
