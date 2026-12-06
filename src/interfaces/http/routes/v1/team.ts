import type { UseCases } from '../../../../application/use-cases.js';
import {
  createStaffController, getStaffController, inviteManagerController, listManagersController, listStaffController,
  reactivateStaffController, removeStaffController, resubmitStaffDocumentsController, staffCredentialsController,
  suspendStaffController, updateStaffController, setStaffPhotoController,
} from '../../controllers/company/team-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { STAFF_DOCUMENT_FIELDS, STAFF_PHOTO_FIELD } from '../../schemas/company/team.schema.js';
import { route, type RouteDefinition } from '../route.js';

/** Equipo de la empresa (CP4.2). Cambiar credenciales, suspender y eliminar son sensibles: se consulta Auth (RS-04). */
export function teamRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.company.team;
  const manager = ['responsable'] as const;
  return [
    route({ method: 'get', path: '/empresa/responsables', roles: manager, handler: listManagersController(svc) }),
    route({ method: 'post', path: '/empresa/responsables', roles: manager, sensitive: true, handler: inviteManagerController(svc) }),

    route({ method: 'get', path: '/empresa/personal', roles: manager, handler: listStaffController(svc) }),
    route({
      method: 'post', path: '/empresa/personal', roles: manager, sensitive: true,
      before: [multipartFiles(STAFF_DOCUMENT_FIELDS, ['datos'])], handler: createStaffController(svc),
    }),
    route({ method: 'get', path: '/empresa/personal/:id', roles: manager, handler: getStaffController(svc) }),
    route({ method: 'patch', path: '/empresa/personal/:id', roles: manager, handler: updateStaffController(svc) }),
    route({ method: 'patch', path: '/empresa/personal/:id/credenciales', roles: manager, sensitive: true, handler: staffCredentialsController(svc) }),
    route({ method: 'post', path: '/empresa/personal/:id/suspender', roles: manager, sensitive: true, handler: suspendStaffController(svc) }),
    route({ method: 'post', path: '/empresa/personal/:id/reactivar', roles: manager, sensitive: true, handler: reactivateStaffController(svc) }),
    route({ method: 'delete', path: '/empresa/personal/:id', roles: manager, sensitive: true, handler: removeStaffController(svc) }),
    route({
      method: 'put', path: '/empresa/personal/:id/foto', roles: manager, before: [multipartFiles([STAFF_PHOTO_FIELD], [])], handler: setStaffPhotoController(svc),
    }),
    route({
      method: 'post', path: '/empresa/personal/:id/documentos', roles: manager,
      before: [multipartFiles(STAFF_DOCUMENT_FIELDS, [])], handler: resubmitStaffDocumentsController(svc),
    }),
  ];
}
