import type { UseCases } from '../../../../application/use-cases.js';
import {
  addZoneController, deleteAddonController, deleteServiceController, deleteZoneController, getCompanyProfileController,
  getVerificationController, listAddonsController, listServicesController, listZonesController, putAddonController,
  putServiceController, resubmitDocumentsController, setCompanyLogoController, updateCompanyProfileController, updateZoneController,
} from '../../controllers/company/company-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { LOGO_FIELD } from '../../schemas/company/company.schema.js';
import { DOCUMENT_FIELDS } from '../../schemas/identity/registration.schema.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Perfil, cobertura, servicios y verificación de la empresa (CP4.1). D-30: con la empresa pendiente el responsable
 * solo lee su perfil y gestiona su verificación (`pending-company-read`); suspendida, solo lee.
 */
export function companyRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.company.management;
  const manager = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/perfil', roles: manager, gate: 'pending-company-read', handler: getCompanyProfileController(svc) }),
    route({ method: 'patch', path: '/empresa/perfil', roles: manager, handler: updateCompanyProfileController(svc) }),
    route({ method: 'put', path: '/empresa/perfil/logo', roles: manager, before: [multipartFiles([LOGO_FIELD], [])], handler: setCompanyLogoController(svc) }),

    route({ method: 'get', path: '/empresa/zonas', roles: manager, handler: listZonesController(svc) }),
    route({ method: 'post', path: '/empresa/zonas', roles: manager, handler: addZoneController(svc) }),
    route({ method: 'patch', path: '/empresa/zonas/:id', roles: manager, handler: updateZoneController(svc) }),
    route({ method: 'delete', path: '/empresa/zonas/:id', roles: manager, handler: deleteZoneController(svc) }),

    route({ method: 'get', path: '/empresa/servicios', roles: manager, handler: listServicesController(svc) }),
    route({ method: 'put', path: '/empresa/servicios/:id', roles: manager, handler: putServiceController(svc) }),
    route({ method: 'delete', path: '/empresa/servicios/:id', roles: manager, handler: deleteServiceController(svc) }),
    route({ method: 'get', path: '/empresa/servicios-adicionales', roles: manager, handler: listAddonsController(svc) }),
    route({ method: 'put', path: '/empresa/servicios-adicionales/:id', roles: manager, handler: putAddonController(svc) }),
    route({ method: 'delete', path: '/empresa/servicios-adicionales/:id', roles: manager, handler: deleteAddonController(svc) }),

    route({ method: 'get', path: '/empresa/verificacion', roles: manager, gate: 'pending-company-read', handler: getVerificationController(svc) }),
    route({
      method: 'post', path: '/empresa/verificacion/documentos', roles: manager, gate: 'pending-company-read',
      before: [multipartFiles(DOCUMENT_FIELDS, [])], handler: resubmitDocumentsController(svc),
    }),
  ];
}
