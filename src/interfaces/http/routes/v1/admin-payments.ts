import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  createAdjustmentController, listAdjustmentsController, voidAdjustmentController,
} from '../../controllers/admin/adjustments-controller.js';
import {
  getPaymentAdminController, listPaymentsAdminController, pendingRefundsController, reconcileController, refundPaymentController,
  setCommissionController, settlePaymentsController, retryRefundController,
} from '../../controllers/admin/payments-controller.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: pagos, reembolsos y liquidaciones (CP6.3, §6.4). Consultar, todos los niveles; mover dinero y fijar
 * la comisión, superadmin y finanzas. El reembolso es sensible (RS-04).
 *
 * BACKEND-3 G8: ajustes de dinero (`finance_adjustments`: superadmin y finanzas), también la lista. Crear y anular son
 * escrituras del administrador (motivo, bitácora); la liquidación incluye los ajustes pendientes de cada empresa.
 */
export function adminPaymentRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.admin.payments;
  const roles = ['administrador'] as const;
  const view = levelsFor('view_payments');
  const finance = levelsFor('finance_operations');
  const adjustments = cases.admin.adjustments;
  const adjust = adminWrite('finance_adjustments');
  const retryRefundWrite = adminWrite('finance_operations');
  return [
    route({ method: 'get', path: '/admin/pagos', roles, levels: view, aal2: true, handler: listPaymentsAdminController(svc) }),
    route({ method: 'get', path: '/admin/pagos/conciliacion', roles, levels: finance, aal2: true, handler: reconcileController(svc) }),
    route({ method: 'get', path: '/admin/pagos/:id', roles, levels: view, aal2: true, handler: getPaymentAdminController(svc) }),
    route({ method: 'post', path: '/admin/pagos/:id/reembolsar', roles, levels: finance, aal2: true, sensitive: true, handler: refundPaymentController(svc) }),
    route({ method: 'get', path: '/admin/reembolsos/pendientes', roles, levels: finance, aal2: true, handler: pendingRefundsController(svc) }),
    route({ method: 'post', path: '/admin/liquidaciones', roles, levels: finance, aal2: true, handler: settlePaymentsController(svc) }),
    route({ method: 'patch', path: '/admin/empresas/:id/comision', roles, levels: finance, aal2: true, handler: setCommissionController(svc) }),
    route({ method: 'get', path: '/admin/ajustes', roles, levels: levelsFor('finance_adjustments'), aal2: true, handler: listAdjustmentsController(adjustments) }),
    adjust({ method: 'post', path: '/admin/ajustes', handler: createAdjustmentController(adjustments) }),
    adjust({ method: 'post', path: '/admin/ajustes/:id/anular', handler: voidAdjustmentController(adjustments) }),
    retryRefundWrite({ method: 'post', path: '/admin/reembolsos/:id/reintentar', handler: retryRefundController(svc) }),
  ];
}