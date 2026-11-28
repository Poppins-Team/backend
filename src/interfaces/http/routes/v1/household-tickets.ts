import type { UseCases } from '../../../../application/use-cases.js';
import { openTicketController, getTicketController, listTicketsController, addTicketMessageController } from '../../controllers/support/household-tickets-controller.js';
import { route, type RouteDefinition } from '../route.js';

export function householdTicketRoutes(cases: UseCases): RouteDefinition[] {
  return [
    route({ method: 'post', path: '/hogar/tickets', roles: ['hogar'], handler: openTicketController(cases.support.householdTickets) }),
    route({ method: 'get', path: '/hogar/tickets', roles: ['hogar'], handler: listTicketsController(cases.support.householdTickets) }),
    route({ method: 'get', path: '/hogar/tickets/:id', roles: ['hogar'], handler: getTicketController(cases.support.householdTickets) }),
    route({ method: 'post', path: '/hogar/tickets/:id/mensajes', roles: ['hogar'], handler: addTicketMessageController(cases.support.householdTickets) }),
  ];
}