import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  agendaController, createSlotController, deleteSlotController, listSlotsController, updateSlotController,
} from '../../controllers/company/schedule-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Agenda y cupos de la empresa (CP4.3). */
export function scheduleRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.company.schedule;
  const responsable = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/cupos', roles: responsable, handler: listSlotsController(svc) }),
    route({ method: 'post', path: '/empresa/cupos', roles: responsable, handler: createSlotController(svc) }),
    route({ method: 'patch', path: '/empresa/cupos/:id', roles: responsable, handler: updateSlotController(svc) }),
    route({ method: 'delete', path: '/empresa/cupos/:id', roles: responsable, handler: deleteSlotController(svc) }),
    route({ method: 'get', path: '/empresa/agenda', roles: responsable, handler: agendaController(svc) }),
  ];
}
