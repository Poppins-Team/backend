import type { UseCases } from '../../../../application/use-cases.js';
import { registerDeviceController, removeDeviceController } from '../../controllers/notifications/devices-controller.js';
import { route, type RouteDefinition, type RouteRole } from '../route.js';

const ALL_ROLES: readonly RouteRole[] = ['hogar', 'responsable', 'personal', 'administrador'];

/** Dispositivos para push (CO-6): todos los roles con sesión; cada quien registra y borra solo los suyos. */
export function deviceRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.notifications.devices;
  return [
    route({ method: 'post', path: '/dispositivos', roles: ALL_ROLES, gate: 'pending-company-read', handler: registerDeviceController(svc) }),
    route({ method: 'delete', path: '/dispositivos/:token', roles: ALL_ROLES, gate: 'pending-company-read', handler: removeDeviceController(svc) }),
  ];
}
