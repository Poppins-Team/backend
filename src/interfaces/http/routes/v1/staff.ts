import type { CasosDeUso } from '../../../../application/use-cases.js';
import { resubmitOwnDocumentsController } from '../../controllers/company/team-controller.js';
import {
  completeController, confirmReceptionController, getAssignmentController, listAssignmentsController, listIncidentsController,
  registerArrivalController, reportIncidentController, startTripController,
} from '../../controllers/staff/field-operations-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { STAFF_DOCUMENT_FIELDS } from '../../schemas/company/team.schema.js';
import { EVIDENCE_FIELD, EVIDENCE_MAX } from '../../schemas/staff/field-operations.schema.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Rol personal (CP5.1, RF-11). No hay rutas de aceptar ni rechazar (el personal confirma la recepción) y ninguna
 * recibe coordenadas (RN-13). Todas exigen personal verificado, salvo el reenvío de sus documentos (D-31).
 */
export function staffRoutes(casos: CasosDeUso): RouteDefinition[] {
  const svc = casos.staff.assignments;
  const personal = ['personal'] as const;
  return [
    route({ method: 'get', path: '/personal/asignaciones', roles: personal, handler: listAssignmentsController(svc) }),
    route({ method: 'get', path: '/personal/asignaciones/:id', roles: personal, handler: getAssignmentController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/confirmar-recepcion', roles: personal, handler: confirmReceptionController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/iniciar-trayecto', roles: personal, handler: startTripController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/registrar-llegada', roles: personal, handler: registerArrivalController(svc) }),
    route({
      method: 'post', path: '/personal/asignaciones/:id/completar', roles: personal,
      before: [multipartFiles([{ name: EVIDENCE_FIELD, maxCount: EVIDENCE_MAX }], ['notasCierre'])], handler: completeController(svc),
    }),
    route({ method: 'post', path: '/personal/asignaciones/:id/incidencias', roles: personal, handler: reportIncidentController(svc) }),
    route({ method: 'get', path: '/personal/incidencias', roles: personal, handler: listIncidentsController(svc) }),
    route({
      method: 'post', path: '/personal/documentos', roles: personal, gate: 'unverified-staff',
      before: [multipartFiles(STAFF_DOCUMENT_FIELDS, [])], handler: resubmitOwnDocumentsController(casos.company.team),
    }),
  ];
}
