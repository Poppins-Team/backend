import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  assignStaffController, cancelCompanyBookingController, getCompanyBookingController, listCompanyBookingsController, reassignStaffController,
} from '../../controllers/company/company-bookings-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Reservas de la empresa (CP4.4). Cancelar mueve dinero (reembolso): es sensible (RS-04). */
export function companyBookingRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.company.bookings;
  const responsable = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/reservas', roles: responsable, handler: listCompanyBookingsController(svc) }),
    route({ method: 'get', path: '/empresa/reservas/:id', roles: responsable, handler: getCompanyBookingController(svc) }),
    route({ method: 'post', path: '/empresa/reservas/:id/asignar', roles: responsable, handler: assignStaffController(svc) }),
    route({ method: 'post', path: '/empresa/reservas/:id/reasignar', roles: responsable, handler: reassignStaffController(svc) }),
    route({ method: 'post', path: '/empresa/reservas/:id/cancelar', roles: responsable, sensitive: true, handler: cancelCompanyBookingController(svc) }),
  ];
}
