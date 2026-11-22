import type { CasosDeUso } from '../../../../application/use-cases.js';
import { completeHouseholdController, registerCompanyController, registerHouseholdController } from '../../controllers/identity/registration-controller.js';
import { routeLimitPerIp } from '../../middlewares/limits.js';
import { multipartFiles } from '../../middlewares/uploads.js';
import { DOCUMENT_FIELDS } from '../../schemas/identity/registration.schema.js';
import { route, type RouteDefinition } from '../route.js';

/** RS-12 (provisional): 10 registros por IP cada 15 minutos, contados aparte para hogar y empresa. */
const REGISTRATION_LIMIT = 10;
const REGISTRATION_WINDOW_MS = 15 * 60_000;

export function registrationRoutes(casos: CasosDeUso): RouteDefinition[] {
  return [
    route({
      method: 'post', path: '/registro/hogar', roles: ['anonymous'],
      before: [routeLimitPerIp(REGISTRATION_LIMIT, REGISTRATION_WINDOW_MS)],
      handler: registerHouseholdController(casos.identity.registration),
    }),
    // D-33: solo una credencial sin rol (Google); sensible porque cambia el app_metadata de la cuenta.
    route({
      method: 'post', path: '/registro/hogar/completar', roles: ['unregistered'], sensitive: true,
      handler: completeHouseholdController(casos.identity.registration),
    }),
    route({
      method: 'post', path: '/registro/empresa', roles: ['anonymous'],
      before: [routeLimitPerIp(REGISTRATION_LIMIT, REGISTRATION_WINDOW_MS), multipartFiles(DOCUMENT_FIELDS, ['datos'])],
      handler: registerCompanyController(casos.identity.registration),
    }),
  ];
}
