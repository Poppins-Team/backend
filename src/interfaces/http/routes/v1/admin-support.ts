import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  assignTicketController, createIncidentAdminController, getTicketAdminController, listIncidentsAdminController, listReviewsAdminController,
  listTicketsAdminController, moderateReviewController, openTicketAdminController, reopenTicketController, replyTicketAdminController,
  resolveTicketController, setIncidentStateController, updateTicketAdminController,
} from '../../controllers/admin/support-controller.js';
import { sendNoticeController } from '../../controllers/admin/notices-controller.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: soporte, disputas, moderación e incidencias (CP6.4, RF-13, §6.4): superadmin, operaciones y
 * soporte. Cancelar una reserva pasó a las rutas de reservas (BACKEND-3 G6, `manage_bookings` con motivo).
 * BACKEND-3 G7: crear, reabrir y editar tickets, crear incidencias y moderar reseñas son escrituras con motivo
 * (`support_operations`); los avisos manuales, `send_notifications`.
 */
export function adminSupportRoutes(cases: UseCases): RouteDefinition[] {
  const support = cases.admin.support;
  const roles = ['administrador'] as const;
  const levels = levelsFor('support_operations');
  const r = (method: 'get' | 'post' | 'patch', path: string, handler: RouteDefinition['handler'], sensitive = false) =>
    route({ method, path, roles, levels, aal2: true, sensitive, handler });
  const write = adminWrite('support_operations');
  const notices = adminWrite('send_notifications');
  return [
    write({ method: 'post', path: '/admin/tickets', handler: openTicketAdminController(support) }),
    write({ method: 'post', path: '/admin/tickets/:id/reabrir', handler: reopenTicketController(support) }),
    write({ method: 'patch', path: '/admin/tickets/:id', handler: updateTicketAdminController(support) }),
    write({ method: 'post', path: '/admin/incidencias', handler: createIncidentAdminController(cases.admin.incidents) }),
    notices({ method: 'post', path: '/admin/notificaciones', handler: sendNoticeController(cases.admin.notices) }),
    r('get', '/admin/tickets', listTicketsAdminController(support)),
    r('get', '/admin/tickets/:id', getTicketAdminController(support)),
    r('post', '/admin/tickets/:id/asignar', assignTicketController(support)),
    r('post', '/admin/tickets/:id/mensajes', replyTicketAdminController(support)),
    r('post', '/admin/tickets/:id/resolver', resolveTicketController(support)),
    r('get', '/admin/resenas', listReviewsAdminController(cases.admin.moderation)),
    write({ method: 'post', path: '/admin/resenas/:id/moderar', handler: moderateReviewController(cases.admin.moderation) }),
    r('get', '/admin/incidencias', listIncidentsAdminController(support)),
    r('patch', '/admin/incidencias/:id', setIncidentStateController(support)),
  ];
}
