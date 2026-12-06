import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  assignTicketController, cancelBookingAdminController, getTicketAdminController, listIncidentsAdminController, listReviewsAdminController,
  listTicketsAdminController, moderateReviewController, replyTicketAdminController, resolveTicketController, setIncidentStateController,
} from '../../controllers/admin/support-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: soporte, disputas, moderación e incidencias (CP6.4, RF-13, §6.4): superadmin, operaciones y
 * soporte. Cancelar una reserva mueve dinero (reembolso del 100 %): es sensible (RS-04).
 */
export function adminSupportRoutes(cases: UseCases): RouteDefinition[] {
  const support = cases.admin.support;
  const roles = ['administrador'] as const;
  const levels = levelsFor('support_operations');
  const r = (method: 'get' | 'post' | 'patch', path: string, handler: RouteDefinition['handler'], sensitive = false) =>
    route({ method, path, roles, levels, aal2: true, sensitive, handler });
  return [
    r('get', '/admin/tickets', listTicketsAdminController(support)),
    r('get', '/admin/tickets/:id', getTicketAdminController(support)),
    r('post', '/admin/tickets/:id/asignar', assignTicketController(support)),
    r('post', '/admin/tickets/:id/mensajes', replyTicketAdminController(support)),
    r('post', '/admin/tickets/:id/resolver', resolveTicketController(support)),
    // B3: cancelar con reembolso total es de superadmin y operaciones (`manage_bookings`); soporte y finanzas solo consultan.
    route({
      method: 'post', path: '/admin/reservas/:id/cancelar', roles, levels: levelsFor('manage_bookings'), aal2: true, sensitive: true,
      handler: cancelBookingAdminController(cases.admin.bookings),
    }),
    r('get', '/admin/resenas', listReviewsAdminController(cases.admin.moderation)),
    r('post', '/admin/resenas/:id/moderar', moderateReviewController(cases.admin.moderation)),
    r('get', '/admin/incidencias', listIncidentsAdminController(support)),
    r('patch', '/admin/incidencias/:id', setIncidentStateController(support)),
  ];
}
