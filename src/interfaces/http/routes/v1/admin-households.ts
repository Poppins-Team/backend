import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import { adminHouseholdsController } from '../../controllers/admin/households-controller.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: hogares (BACKEND-3 G3, DEC-12, D-1). Las escrituras piden `manage_households` (superadmin y
 * operaciones) con `aal2`, sesión real y motivo; las lecturas, `view_accounts`. Los métodos de pago solo se leen
 * (enmascarados) y se borran: el administrador no los crea (§8).
 */
export function adminHouseholdRoutes(cases: UseCases): RouteDefinition[] {
  const c = adminHouseholdsController(cases.admin.households);
  const roles = ['administrador'] as const;
  const view = levelsFor('view_accounts');
  const write = adminWrite('manage_households');
  const base = '/admin/cuentas/hogar';
  return [
    write({ method: 'post', path: base, handler: c.create }),
    write({ method: 'patch', path: `${base}/:id`, handler: c.update }),
    route({ method: 'get', path: `${base}/:id/direcciones`, roles, levels: view, aal2: true, handler: c.listAddresses }),
    write({ method: 'post', path: `${base}/:id/direcciones`, handler: c.addAddress }),
    write({ method: 'patch', path: `${base}/:id/direcciones/:idDireccion`, handler: c.updateAddress }),
    write({ method: 'delete', path: `${base}/:id/direcciones/:idDireccion`, handler: c.deleteAddress }),
    route({ method: 'get', path: `${base}/:id/telefonos`, roles, levels: view, aal2: true, handler: c.listPhones }),
    write({ method: 'post', path: `${base}/:id/telefonos`, handler: c.addPhone }),
    write({ method: 'patch', path: `${base}/:id/telefonos/:idTelefono`, handler: c.updatePhone }),
    write({ method: 'delete', path: `${base}/:id/telefonos/:idTelefono`, handler: c.deletePhone }),
    route({ method: 'get', path: `${base}/:id/metodos-pago`, roles, levels: view, aal2: true, sensitive: true, handler: c.listPaymentMethods }),
    write({ method: 'delete', path: `${base}/:id/metodos-pago/:idMetodoPago`, handler: c.deletePaymentMethod }),
  ];
}
