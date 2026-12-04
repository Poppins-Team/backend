import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import { getSettingsController, updateSettingsController } from '../../controllers/admin/settings-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Administración: parámetros generales (CO-5, 1.4.5.3). Los lee cualquier nivel; los edita solo el superadmin. */
export function adminSettingsRoutes(cases: UseCases): RouteDefinition[] {
  const roles = ['administrador'] as const;
  const svc = cases.admin.settings;
  return [
    route({ method: 'get', path: '/admin/configuracion', roles, levels: levelsFor('view_settings'), aal2: true, handler: getSettingsController(svc) }),
    route({ method: 'patch', path: '/admin/configuracion', roles, levels: levelsFor('edit_settings'), aal2: true, sensitive: true, handler: updateSettingsController(svc) }),
  ];
}
