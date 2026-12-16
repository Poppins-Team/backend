import type { UseCases } from '../../../../application/use-cases.js';
import {
  companyPaymentsController, companyReviewsController, metricsController, reportReviewController,
} from '../../controllers/company/insights-controller.js';
import {
  addTicketMessageController, getTicketController, listCompanyTicketsController, openTicketController,
} from '../../controllers/support/household-tickets-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Métricas, pagos, reseñas y tickets de la empresa (CP4.5). Los tickets usan los mismos controladores que los del
 * hogar: el servicio de la empresa aplica su propia propiedad (§6.5).
 */
export function companyInsightRoutes(cases: UseCases): RouteDefinition[] {
  const insights = cases.company.insights;
  const tickets = cases.company.tickets;
  const manager = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/metricas', roles: manager, handler: metricsController(insights) }),
    route({ method: 'get', path: '/empresa/pagos', roles: manager, handler: companyPaymentsController(insights) }),
    route({ method: 'get', path: '/empresa/resenas', roles: manager, handler: companyReviewsController(insights) }),
    route({ method: 'post', path: '/empresa/resenas/:id/reportar', roles: manager, handler: reportReviewController(insights) }),
    route({ method: 'get', path: '/empresa/tickets', roles: manager, handler: listCompanyTicketsController(tickets) }),
    route({ method: 'post', path: '/empresa/tickets', roles: manager, handler: openTicketController(tickets) }),
    route({ method: 'get', path: '/empresa/tickets/:id', roles: manager, handler: getTicketController(tickets) }),
    route({ method: 'post', path: '/empresa/tickets/:id/mensajes', roles: manager, handler: addTicketMessageController(tickets) }),
  ];
}
