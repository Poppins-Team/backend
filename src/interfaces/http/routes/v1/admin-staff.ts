import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import { adminCompanyScope } from '../../controllers/admin/companies-controller.js';
import { adminStaffController, adminStaffScope } from '../../controllers/admin/staff-controller.js';
import {
  getStaffController, listStaffController, resubmitStaffDocumentsController, setStaffPhotoController, updateStaffController,
} from '../../controllers/company/team-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { ADMIN_MULTIPART_TEXT_FIELDS } from '../../schemas/admin/companies.schema.js';
import { STAFF_DOCUMENT_FIELDS, STAFF_PHOTO_FIELD } from '../../schemas/company/team.schema.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: personal de las empresas (BACKEND-3 G5). Las escrituras piden `manage_staff` (superadmin y
 * operaciones) con `aal2`, sesión real y motivo; las lecturas, `view_accounts` (superadmin, operaciones y soporte:
 * adenda de G8, para que finanzas no lea los datos del personal).
 * Usan los mismos controladores y casos de uso que la empresa (§3.1): la cuenta nace sin contraseña (D-1) y el
 * personal, pendiente de verificación. Suspender, reactivar, borrar y cambiar credenciales siguen por /admin/cuentas.
 */
export function adminStaffRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.admin.companies;
  const team = cases.company.team;
  const c = adminStaffController(svc, team);
  const roles = ['administrador'] as const;
  const view = levelsFor('view_accounts');
  const write = adminWrite('manage_staff');
  const staff = adminStaffScope(svc);
  return [
    route({ method: 'get', path: '/admin/empresas/:id/personal', roles, levels: view, aal2: true, handler: listStaffController(team, adminCompanyScope(svc)) }),
    write({ method: 'post', path: '/admin/empresas/:id/personal', handler: c.create }),
    route({ method: 'get', path: '/admin/personal/:id', roles, levels: view, aal2: true, handler: getStaffController(team, staff) }),
    write({ method: 'patch', path: '/admin/personal/:id', handler: updateStaffController(team, staff) }),
    write({
      method: 'put', path: '/admin/personal/:id/foto', before: [multipartFiles([STAFF_PHOTO_FIELD], ADMIN_MULTIPART_TEXT_FIELDS)],
      handler: setStaffPhotoController(team, staff),
    }),
    write({
      method: 'post', path: '/admin/personal/:id/documentos', before: [multipartFiles(STAFF_DOCUMENT_FIELDS, ADMIN_MULTIPART_TEXT_FIELDS)],
      handler: resubmitStaffDocumentsController(team, staff),
    }),
  ];
}
