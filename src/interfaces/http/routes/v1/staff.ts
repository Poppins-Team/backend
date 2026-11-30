import type { UseCases } from '../../../../application/use-cases.js';
import { resubmitOwnDocumentsController, updateOwnAvailabilityController } from '../../controllers/company/team-controller.js';
import {
  completeController, confirmReceptionController, getAssignmentController, listAssignmentsController, listIncidentsController,
  registerArrivalController, reportIncidentController, startCleaningController, startTripController,
} from '../../controllers/staff/field-operations-controller.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { STAFF_DOCUMENT_FIELDS } from '../../schemas/company/team.schema.js';
import { EVIDENCE_FIELD, EVIDENCE_MAX } from '../../schemas/staff/field-operations.schema.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Rol personal (CP5.1, RF-11). No hay rutas de aceptar ni rechazar (el personal confirma la recepción) y ninguna
 * recibe coordenadas (RN-13). Todas exigen personal verificado, salvo el reenvío de sus documentos (D-31).
 */
export function staffRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.staff.assignments;
  const staff = ['personal'] as const;
  return [
    route({ method: 'get', path: '/personal/asignaciones', roles: staff, handler: listAssignmentsController(svc) }),
    route({ method: 'get', path: '/personal/asignaciones/:id', roles: staff, handler: getAssignmentController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/confirmar-recepcion', roles: staff, handler: confirmReceptionController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/iniciar-trayecto', roles: staff, handler: startTripController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/registrar-llegada', roles: staff, handler: registerArrivalController(svc) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/iniciar-limpieza', roles: staff, handler: startCleaningController(svc) }),
    route({
      method: 'post', path: '/personal/asignaciones/:id/completar', roles: staff,
      before: [multipartFiles([{ name: EVIDENCE_FIELD, maxCount: EVIDENCE_MAX }], ['notasCierre'])], handler: completeController(svc),
    }),
    route({ method: 'patch', path: '/personal/disponibilidad', roles: staff, handler: updateOwnAvailabilityController(cases.company.team) }),
    route({ method: 'post', path: '/personal/asignaciones/:id/incidencias', roles: staff, handler: reportIncidentController(svc) }),
    route({ method: 'get', path: '/personal/incidencias', roles: staff, handler: listIncidentsController(svc) }),
    route({
      method: 'post', path: '/personal/documentos', roles: staff, gate: 'unverified-staff',
      before: [multipartFiles(STAFF_DOCUMENT_FIELDS, [])], handler: resubmitOwnDocumentsController(cases.company.team),
    }),
  ];
}
