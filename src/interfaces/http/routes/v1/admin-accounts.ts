import type { CasosDeUso } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  accountCredentialsController, changeAdminLevelController, createAdminController, getAccountController, listAccountsController,
  reactivateAccountController, removeAccountController, suspendAccountController,
} from '../../controllers/admin/accounts-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: cuentas y administradores (CP6.2, §6.2, §6.4). Consultar admite soporte; gestionar, superadmin y
 * operaciones; crear administradores y cambiar su nivel, solo superadmin. Credenciales, eliminación y administradores
 * son sensibles: se consulta Auth antes de atender (RS-04).
 */
export function adminAccountRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.admin.accounts;
  const roles = ['administrador'] as const;
  const view = levelsFor('view_accounts');
  const manage = levelsFor('manage_accounts');
  const admins = levelsFor('manage_admins');
  return [
    route({ method: 'get', path: '/admin/cuentas', roles, levels: view, aal2: true, handler: listAccountsController(svc) }),
    route({ method: 'get', path: '/admin/cuentas/:rol/:id', roles, levels: view, aal2: true, handler: getAccountController(svc) }),
    route({ method: 'post', path: '/admin/cuentas/:rol/:id/suspender', roles, levels: manage, aal2: true, handler: suspendAccountController(svc) }),
    route({ method: 'post', path: '/admin/cuentas/:rol/:id/reactivar', roles, levels: manage, aal2: true, handler: reactivateAccountController(svc) }),
    route({ method: 'patch', path: '/admin/cuentas/:rol/:id/credenciales', roles, levels: manage, aal2: true, sensitive: true, handler: accountCredentialsController(svc) }),
    route({ method: 'delete', path: '/admin/cuentas/:rol/:id', roles, levels: manage, aal2: true, sensitive: true, handler: removeAccountController(svc) }),
    route({ method: 'post', path: '/admin/administradores', roles, levels: admins, aal2: true, sensitive: true, handler: createAdminController(svc) }),
    route({ method: 'patch', path: '/admin/administradores/:id/nivel', roles, levels: admins, aal2: true, sensitive: true, handler: changeAdminLevelController(svc) }),
  ];
}
