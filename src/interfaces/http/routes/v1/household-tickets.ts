import type { CasosDeUso } from '../../../../application/use-cases.js';
import { openTicketController, getTicketController, listTicketsController, addTicketMessageController } from '../../controllers/support/household-tickets-controller.js';
import { route, type RouteDefinition } from '../route.js';

export function householdTicketRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({ method: 'post', path: '/hogar/tickets', roles: ['hogar'], handler: openTicketController(casos.support.householdTickets) }),
    route({ method: 'get', path: '/hogar/tickets', roles: ['hogar'], handler: listTicketsController(casos.support.householdTickets) }),
    route({ method: 'get', path: '/hogar/tickets/:id', roles: ['hogar'], handler: getTicketController(casos.support.householdTickets) }),
    route({ method: 'post', path: '/hogar/tickets/:id/mensajes', roles: ['hogar'], handler: addTicketMessageController(casos.support.householdTickets) }),
  ];
}