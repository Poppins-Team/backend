import type { CasosDeUso } from '../../../../application/use-cases.js';
import { createReviewController, listReviewsController } from '../../controllers/reviews/reviews-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Reseñas del hogar (CP3.6). */
export function reviewRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({ method: 'post', path: '/hogar/reservas/:id/resena', roles: ['hogar'], handler: createReviewController(casos.reviews) }),
    route({ method: 'get', path: '/hogar/resenas', roles: ['hogar'], handler: listReviewsController(casos.reviews) }),
  ];
}
