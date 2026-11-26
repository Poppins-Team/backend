import type { CasosDeUso } from '../../../../application/use-cases.js';
import { listNotificationsController, markAllReadController, markReadController } from '../../controllers/notifications/notifications-controller.js';
import { route, type RouteDefinition, type RouteRole } from '../route.js';

const ALL_ROLES: readonly RouteRole[] = ['hogar', 'responsable', 'personal', 'administrador'];

/** Notificaciones propias (CP7.1): todos los roles; el responsable de una empresa pendiente también las lee (D-30). */
export function notificationRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.notifications.inbox;
  return [
    route({ method: 'get', path: '/notificaciones', roles: ALL_ROLES, gate: 'pending-company-read', handler: listNotificationsController(svc) }),
    route({ method: 'patch', path: '/notificaciones/:id/leida', roles: ALL_ROLES, gate: 'pending-company-read', handler: markReadController(svc) }),
    route({ method: 'post', path: '/notificaciones/leer-todas', roles: ALL_ROLES, gate: 'pending-company-read', handler: markAllReadController(svc) }),
  ];
}
