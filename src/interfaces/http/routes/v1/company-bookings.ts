import type { UseCases } from '../../../../application/use-cases.js';
import {
  assignStaffController, cancelCompanyBookingController, getCompanyBookingController, listCompanyBookingsController, reassignStaffController,
} from '../../controllers/company/company-bookings-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Reservas de la empresa (CP4.4). Cancelar mueve dinero (reembolso): es sensible (RS-04). */
export function companyBookingRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.company.bookings;
  const manager = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/reservas', roles: manager, handler: listCompanyBookingsController(svc) }),
    route({ method: 'get', path: '/empresa/reservas/:id', roles: manager, handler: getCompanyBookingController(svc) }),
    route({ method: 'post', path: '/empresa/reservas/:id/asignar', roles: manager, handler: assignStaffController(svc) }),
    route({ method: 'post', path: '/empresa/reservas/:id/reasignar', roles: manager, handler: reassignStaffController(svc) }),
    route({ method: 'post', path: '/empresa/reservas/:id/cancelar', roles: manager, sensitive: true, handler: cancelCompanyBookingController(svc) }),
  ];
}
