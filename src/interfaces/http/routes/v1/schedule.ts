import type { UseCases } from '../../../../application/use-cases.js';
import {
  scheduleController, createSlotController, deleteSlotController, listSlotsController, updateSlotController,
} from '../../controllers/company/schedule-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Agenda y cupos de la empresa (CP4.3). */
export function scheduleRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.company.schedule;
  const manager = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/cupos', roles: manager, handler: listSlotsController(svc) }),
    route({ method: 'post', path: '/empresa/cupos', roles: manager, handler: createSlotController(svc) }),
    route({ method: 'patch', path: '/empresa/cupos/:id', roles: manager, handler: updateSlotController(svc) }),
    route({ method: 'delete', path: '/empresa/cupos/:id', roles: manager, handler: deleteSlotController(svc) }),
    route({ method: 'get', path: '/empresa/agenda', roles: manager, handler: scheduleController(svc) }),
  ];
}
