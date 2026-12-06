import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  approveStaffController, certifyCompanyController, documentUrlController, getCompanyAdminController, getStaffVerificationController,
  listCompaniesAdminController, listVerificationsController, reactivateCompanyController, rejectCompanyController, rejectStaffController,
  suspendCompanyController,
} from '../../controllers/admin/certification-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: certificación de empresas y verificación de personal (CP6.1, §6.4). Todo /admin exige aal2
 * (D-34). Ver un documento es sensible: se consulta Auth antes de firmar la URL (RS-04).
 */
export function adminCertificationRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.admin.certification;
  const admin = ['administrador'] as const;
  const levels = levelsFor('certify_companies');
  const r = (method: 'get' | 'post', path: string, handler: RouteDefinition['handler']) => route({ method, path, roles: admin, levels, aal2: true, handler });
  // B3: ver las empresas lo pueden todos los niveles; certificar, suspender y reactivar siguen siendo de operaciones.
  const viewCompanies = levelsFor('view_companies');
  return [
    route({ method: 'get', path: '/admin/empresas', roles: admin, levels: viewCompanies, aal2: true, handler: listCompaniesAdminController(svc) }),
    route({ method: 'get', path: '/admin/empresas/:id', roles: admin, levels: viewCompanies, aal2: true, handler: getCompanyAdminController(svc) }),
    r('post', '/admin/empresas/:id/certificar', certifyCompanyController(svc)),
    r('post', '/admin/empresas/:id/rechazar', rejectCompanyController(svc)),
    r('post', '/admin/empresas/:id/suspender', suspendCompanyController(svc)),
    r('post', '/admin/empresas/:id/reactivar', reactivateCompanyController(svc)),
    r('get', '/admin/verificaciones', listVerificationsController(svc)),
    r('get', '/admin/verificaciones/personal/:id', getStaffVerificationController(svc)),
    r('post', '/admin/verificaciones/personal/:id/aprobar', approveStaffController(svc)),
    r('post', '/admin/verificaciones/personal/:id/rechazar', rejectStaffController(svc)),
    route({
      method: 'get', path: '/admin/documentos/:tipo/:id/url', roles: admin, levels: levelsFor('view_verification_documents'), aal2: true,
      sensitive: true, handler: documentUrlController(svc),
    }),
  ];
}
