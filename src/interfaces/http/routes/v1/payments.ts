import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  notificationController, paymentStatusController, simulatedPayPageController, startPaymentController,
} from '../../controllers/payments/payments-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Pagos del hogar (CP3.4). */
export function paymentRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({ method: 'post', path: '/hogar/reservas/:id/pago', roles: ['hogar'], sensitive: true, handler: startPaymentController(casos.payments.checkout) }),
    route({ method: 'get', path: '/hogar/reservas/:id/pago', roles: ['hogar'], handler: paymentStatusController(casos.payments.checkout) }),
    route({ method: 'post', path: '/pagos/notificacion', roles: ['anonymous'], handler: notificationController(casos.payments.checkout) }),
    route({ method: 'get', path: '/pasarela-simulada/pagar/:ref', roles: ['anonymous'], handler: simulatedPayPageController(casos.payments.simulator, casos.payments.checkout) }),
  ];
}