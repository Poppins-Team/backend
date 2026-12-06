import type { UseCases } from '../../../../application/use-cases.js';
import { createReviewController, listCompanyReviewsController, listReviewsController } from '../../controllers/reviews/reviews-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Reseñas del hogar (CP3.6). */
export function reviewRoutes(cases: UseCases): RouteDefinition[] {
  return [
    route({ method: 'post', path: '/hogar/reservas/:id/resena', roles: ['hogar'], handler: createReviewController(cases.reviews) }),
    route({ method: 'get', path: '/hogar/empresas/:id/resenas', roles: ['hogar'], handler: listCompanyReviewsController(cases.reviews) }),
    route({ method: 'get', path: '/hogar/resenas', roles: ['hogar'], handler: listReviewsController(cases.reviews) }),
  ];
}
