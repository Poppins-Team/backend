import type { CasosDeUso } from '../../../../application/use-cases.js';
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
export function companyRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.company.management;
  const responsable = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/perfil', roles: responsable, gate: 'pending-company-read', handler: getCompanyProfileController(svc) }),
    route({ method: 'patch', path: '/empresa/perfil', roles: responsable, handler: updateCompanyProfileController(svc) }),
    route({ method: 'put', path: '/empresa/perfil/logo', roles: responsable, before: [multipartFiles([LOGO_FIELD], [])], handler: setCompanyLogoController(svc) }),

    route({ method: 'get', path: '/empresa/zonas', roles: responsable, handler: listZonesController(svc) }),
    route({ method: 'post', path: '/empresa/zonas', roles: responsable, handler: addZoneController(svc) }),
    route({ method: 'patch', path: '/empresa/zonas/:id', roles: responsable, handler: updateZoneController(svc) }),
    route({ method: 'delete', path: '/empresa/zonas/:id', roles: responsable, handler: deleteZoneController(svc) }),

    route({ method: 'get', path: '/empresa/servicios', roles: responsable, handler: listServicesController(svc) }),
    route({ method: 'put', path: '/empresa/servicios/:id', roles: responsable, handler: putServiceController(svc) }),
    route({ method: 'delete', path: '/empresa/servicios/:id', roles: responsable, handler: deleteServiceController(svc) }),
    route({ method: 'get', path: '/empresa/servicios-adicionales', roles: responsable, handler: listAddonsController(svc) }),
    route({ method: 'put', path: '/empresa/servicios-adicionales/:id', roles: responsable, handler: putAddonController(svc) }),
    route({ method: 'delete', path: '/empresa/servicios-adicionales/:id', roles: responsable, handler: deleteAddonController(svc) }),

    route({ method: 'get', path: '/empresa/verificacion', roles: responsable, gate: 'pending-company-read', handler: getVerificationController(svc) }),
    route({
      method: 'post', path: '/empresa/verificacion/documentos', roles: responsable, gate: 'pending-company-read',
      before: [multipartFiles(DOCUMENT_FIELDS, [])], handler: resubmitDocumentsController(svc),
    }),
  ];
}
