import type { UseCases } from '../../../../application/use-cases.js';
import {
  notificationController, paymentHistoryController, paymentStatusController, simulatedPayPageController, startPaymentController,
} from '../../controllers/payments/payments-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Pagos del hogar (CP3.4). */
export function paymentRoutes(cases: UseCases): RouteDefinition[] {
  return [
    route({ method: 'post', path: '/hogar/reservas/:id/pago', roles: ['hogar'], sensitive: true, handler: startPaymentController(cases.payments.checkout) }),
    route({ method: 'get', path: '/hogar/reservas/:id/pago', roles: ['hogar'], handler: paymentStatusController(cases.payments.checkout) }),
    route({ method: 'get', path: '/hogar/pagos', roles: ['hogar'], handler: paymentHistoryController(cases.payments.history) }),
    route({ method: 'post', path: '/pagos/notificacion', roles: ['anonymous'], handler: notificationController(cases.payments.checkout) }),
    route({ method: 'get', path: '/pasarela-simulada/pagar/:ref', roles: ['anonymous'], handler: simulatedPayPageController(cases.payments.simulator, cases.payments.checkout) }),
  ];
}