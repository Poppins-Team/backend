import type { CasosDeUso } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  getPaymentAdminController, listPaymentsAdminController, pendingRefundsController, reconcileController, refundPaymentController,
  setCommissionController, settlePaymentsController,
} from '../../controllers/admin/payments-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: pagos, reembolsos y liquidaciones (CP6.3, §6.4). Consultar, todos los niveles; mover dinero y fijar
 * la comisión, superadmin y finanzas. El reembolso es sensible (RS-04).
 */
export function adminPaymentRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.admin.payments;
  const roles = ['administrador'] as const;
  const view = levelsFor('view_payments');
  const finance = levelsFor('finance_operations');
  return [
    route({ method: 'get', path: '/admin/pagos', roles, levels: view, aal2: true, handler: listPaymentsAdminController(svc) }),
    route({ method: 'get', path: '/admin/pagos/conciliacion', roles, levels: finance, aal2: true, handler: reconcileController(svc) }),
    route({ method: 'get', path: '/admin/pagos/:id', roles, levels: view, aal2: true, handler: getPaymentAdminController(svc) }),
    route({ method: 'post', path: '/admin/pagos/:id/reembolsar', roles, levels: finance, aal2: true, sensitive: true, handler: refundPaymentController(svc) }),
    route({ method: 'get', path: '/admin/reembolsos/pendientes', roles, levels: finance, aal2: true, handler: pendingRefundsController(svc) }),
    route({ method: 'post', path: '/admin/liquidaciones', roles, levels: finance, aal2: true, handler: settlePaymentsController(svc) }),
    route({ method: 'patch', path: '/admin/empresas/:id/comision', roles, levels: finance, aal2: true, handler: setCommissionController(svc) }),
  ];
}
