import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  createStaffController, getStaffController, inviteManagerController, listManagersController, listStaffController,
  reactivateStaffController, removeStaffController, resubmitStaffDocumentsController, staffCredentialsController,
  suspendStaffController, updateStaffController,
} from '../../controllers/company/team-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { STAFF_DOCUMENT_FIELDS } from '../../schemas/company/team.schema.js';
import { route, type RouteDefinition } from '../route.js';

/** Equipo de la empresa (CP4.2). Cambiar credenciales, suspender y eliminar son sensibles: se consulta Auth (RS-04). */
export function teamRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.company.team;
  const responsable = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/responsables', roles: responsable, handler: listManagersController(svc) }),
    route({ method: 'post', path: '/empresa/responsables', roles: responsable, sensitive: true, handler: inviteManagerController(svc) }),

    route({ method: 'get', path: '/empresa/personal', roles: responsable, handler: listStaffController(svc) }),
    route({
      method: 'post', path: '/empresa/personal', roles: responsable, sensitive: true,
      before: [multipartFiles(STAFF_DOCUMENT_FIELDS, ['datos'])], handler: createStaffController(svc),
    }),
    route({ method: 'get', path: '/empresa/personal/:id', roles: responsable, handler: getStaffController(svc) }),
    route({ method: 'patch', path: '/empresa/personal/:id', roles: responsable, handler: updateStaffController(svc) }),
    route({ method: 'patch', path: '/empresa/personal/:id/credenciales', roles: responsable, sensitive: true, handler: staffCredentialsController(svc) }),
    route({ method: 'post', path: '/empresa/personal/:id/suspender', roles: responsable, sensitive: true, handler: suspendStaffController(svc) }),
    route({ method: 'post', path: '/empresa/personal/:id/reactivar', roles: responsable, sensitive: true, handler: reactivateStaffController(svc) }),
    route({ method: 'delete', path: '/empresa/personal/:id', roles: responsable, sensitive: true, handler: removeStaffController(svc) }),
    route({
      method: 'post', path: '/empresa/personal/:id/documentos', roles: responsable,
      before: [multipartFiles(STAFF_DOCUMENT_FIELDS, [])], handler: resubmitStaffDocumentsController(svc),
    }),
  ];
}
