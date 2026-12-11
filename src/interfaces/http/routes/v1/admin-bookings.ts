import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  adminBookingManagementController, getBookingAdminController, listBookingsAdminController,
} from '../../controllers/admin/bookings-controller.js';
import { cancelBookingAdminController } from '../../controllers/admin/support-controller.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: reservas. Consultar (CO-4, §1.4.5.4) es de todos los niveles (`view_bookings`). BACKEND-3 G6: crear a
 * nombre del hogar (D-2), asignar, reasignar, reprogramar (D-3), resolver la revisión, editar y cancelar piden
 * `manage_bookings` (superadmin y operaciones) con `aal2`, sesión real y motivo (Anexo B).
 */
export function adminBookingRoutes(cases: UseCases): RouteDefinition[] {
  const roles = ['administrador'] as const;
  const levels = levelsFor('view_bookings');
  const svc = cases.admin.bookingQueries;
  const c = adminBookingManagementController(cases.admin.bookings);
  const write = adminWrite('manage_bookings');
  return [
    route({ method: 'get', path: '/admin/reservas', roles, levels, aal2: true, handler: listBookingsAdminController(svc) }),
    write({ method: 'post', path: '/admin/reservas', handler: c.create }),
    route({ method: 'get', path: '/admin/reservas/:id', roles, levels, aal2: true, handler: getBookingAdminController(svc) }),
    write({ method: 'patch', path: '/admin/reservas/:id', handler: c.update }),
    route({ method: 'get', path: '/admin/reservas/:id/personal-sugerido', roles, levels, aal2: true, handler: c.suggested }),
    write({ method: 'post', path: '/admin/reservas/:id/asignar', handler: c.assign }),
    write({ method: 'post', path: '/admin/reservas/:id/reasignar', handler: c.reassign }),
    write({ method: 'post', path: '/admin/reservas/:id/reprogramar', handler: c.reschedule }),
    write({ method: 'post', path: '/admin/reservas/:id/resolver-revision', handler: c.resolveReview }),
    write({ method: 'post', path: '/admin/reservas/:id/cancelar', handler: cancelBookingAdminController(cases.admin.bookings) }),
  ];
}
