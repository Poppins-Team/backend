import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  companyPaymentsController, companyReviewsController, metricsController, reportReviewController,
} from '../../controllers/company/insights-controller.js';
import {
  addTicketMessageController, getTicketController, listTicketsController, openTicketController,
} from '../../controllers/support/household-tickets-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Métricas, pagos, reseñas y tickets de la empresa (CP4.5). Los tickets usan los mismos controladores que los del
 * hogar: el servicio de la empresa aplica su propia propiedad (§6.5).
 */
export function companyInsightRoutes(casos: CasosDeUso): RouteDefinition[] {
  const insights = casos.company.insights;
  const tickets = casos.company.tickets;
  const responsable = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/metricas', roles: responsable, handler: metricsController(insights) }),
    route({ method: 'get', path: '/empresa/pagos', roles: responsable, handler: companyPaymentsController(insights) }),
    route({ method: 'get', path: '/empresa/resenas', roles: responsable, handler: companyReviewsController(insights) }),
    route({ method: 'post', path: '/empresa/resenas/:id/reportar', roles: responsable, handler: reportReviewController(insights) }),
    route({ method: 'get', path: '/empresa/tickets', roles: responsable, handler: listTicketsController(tickets) }),
    route({ method: 'post', path: '/empresa/tickets', roles: responsable, handler: openTicketController(tickets) }),
    route({ method: 'get', path: '/empresa/tickets/:id', roles: responsable, handler: getTicketController(tickets) }),
    route({ method: 'post', path: '/empresa/tickets/:id/mensajes', roles: responsable, handler: addTicketMessageController(tickets) }),
  ];
}
