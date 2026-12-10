import { levelsFor, type AdminCapability } from '../../../application/identity/contract.js';
import { route, type RouteDefinition, type RouteInput } from './route.js';

/** Lo que declara una escritura del administrador; el resto lo fija `adminWrite`. */
export type AdminWriteInput = Omit<RouteInput, 'roles' | 'levels' | 'aal2' | 'sensitive' | 'reason' | 'gate' | 'skipConsent'> & {
  method: Exclude<RouteInput['method'], 'get'>;
};

/**
 * BACKEND-3 G1 (§3.4): toda escritura del administrador se declara con esta ayuda. Fija el rol, los niveles de la
 * capacidad (Anexo B), el segundo factor (`aal2`), la consulta de la sesión en Auth (`sensitive`) y el `motivo`
 * obligatorio, que el controlador lee con `getAdminReason(res)` y pasa al caso de uso para la bitácora.
 *
 *   const write = adminWrite('manage_sectors');
 *   write({ method: 'post', path: '/admin/sectores', handler: createSectorController(svc) });
 */
export function adminWrite(capability: AdminCapability): (input: AdminWriteInput) => RouteDefinition {
  const levels = levelsFor(capability);
  return (input) => route({ ...input, roles: ['administrador'], levels, aal2: true, sensitive: true, reason: true });
}
