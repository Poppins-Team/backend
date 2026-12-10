import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import { adminCompaniesController, adminCompanyScope } from '../../controllers/admin/companies-controller.js';
import {
  addZoneController, deleteAddonController, deleteServiceController, deleteZoneController, listAddonsController, listServicesController,
  listZonesController, putAddonController, putServiceController, resubmitDocumentsController, setCompanyLogoController, updateZoneController,
} from '../../controllers/company/company-controller.js';
import {
  createSlotController, deleteSlotController, listSlotsController, updateSlotController,
} from '../../controllers/company/schedule-controller.js';
import { listManagersController } from '../../controllers/company/team-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { ADMIN_MULTIPART_TEXT_FIELDS } from '../../schemas/admin/companies.schema.js';
import { LOGO_FIELD } from '../../schemas/company/company.schema.js';
import { DOCUMENT_FIELDS } from '../../schemas/identity/registration.schema.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: empresas y responsables (BACKEND-3 G4). Las escrituras piden `manage_companies` (superadmin y
 * operaciones) con `aal2`, sesión real y motivo; las lecturas, `view_companies`. Zonas, servicios, adicionales, cupos
 * y responsables usan los mismos controladores y casos de uso que la empresa, a nombre de la empresa de `:id`
 * (§3.1): mismas reglas (409 de zona con personal, solapes de cupos, advertencia de capacidad, precio congelado).
 */
export function adminCompanyRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.admin.companies;
  const management = cases.company.management;
  const c = adminCompaniesController(svc, management, cases.company.team);
  const roles = ['administrador'] as const;
  const view = levelsFor('view_companies');
  const write = adminWrite('manage_companies');
  const read = (path: string, handler: RouteDefinition['handler']) => route({ method: 'get', path, roles, levels: view, aal2: true, handler });
  const base = '/admin/empresas/:id';
  const at = (param: string) => adminCompanyScope(svc, param);
  return [
    write({ method: 'post', path: '/admin/empresas', handler: c.create }),
    write({ method: 'patch', path: base, handler: c.update }),
    write({
      method: 'put', path: `${base}/logo`, before: [multipartFiles([LOGO_FIELD], ADMIN_MULTIPART_TEXT_FIELDS)],
      handler: setCompanyLogoController(management, at('id')),
    }),
    write({
      method: 'post', path: `${base}/verificacion/documentos`, before: [multipartFiles(DOCUMENT_FIELDS, ADMIN_MULTIPART_TEXT_FIELDS)],
      handler: resubmitDocumentsController(management, at('id')),
    }),

    read(`${base}/zonas`, listZonesController(management, at('id'))),
    write({ method: 'post', path: `${base}/zonas`, handler: addZoneController(management, at('id')) }),
    write({ method: 'patch', path: `${base}/zonas/:idZona`, handler: updateZoneController(management, at('idZona')) }),
    write({ method: 'delete', path: `${base}/zonas/:idZona`, handler: deleteZoneController(management, at('idZona')) }),

    read(`${base}/servicios`, listServicesController(management, at('id'))),
    write({ method: 'put', path: `${base}/servicios/:idCategoria`, handler: putServiceController(management, at('idCategoria')) }),
    write({ method: 'delete', path: `${base}/servicios/:idCategoria`, handler: deleteServiceController(management, at('idCategoria')) }),
    read(`${base}/servicios-adicionales`, listAddonsController(management, at('id'))),
    write({ method: 'put', path: `${base}/servicios-adicionales/:idServicioAdicional`, handler: putAddonController(management, at('idServicioAdicional')) }),
    write({ method: 'delete', path: `${base}/servicios-adicionales/:idServicioAdicional`, handler: deleteAddonController(management, at('idServicioAdicional')) }),

    read(`${base}/cupos`, listSlotsController(cases.company.schedule, at('id'))),
    write({ method: 'post', path: `${base}/cupos`, handler: createSlotController(cases.company.schedule, at('id')) }),
    write({ method: 'patch', path: `${base}/cupos/:idCupo`, handler: updateSlotController(cases.company.schedule, at('idCupo')) }),
    write({ method: 'delete', path: `${base}/cupos/:idCupo`, handler: deleteSlotController(cases.company.schedule, at('idCupo')) }),

    read(`${base}/responsables`, listManagersController(cases.company.team, at('id'))),
    write({ method: 'post', path: `${base}/responsables`, handler: c.inviteManager }),
    // Suspender, reactivar y borrar un responsable siguen por /admin/cuentas/responsable/{id} (G4.8).
    write({ method: 'patch', path: '/admin/responsables/:id', handler: c.updateManager }),
  ];
}
