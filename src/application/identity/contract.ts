import type { ActorContext } from '../../domain/identity/actor.js';
import type { AccessRequirement } from '../../domain/identity/authorization.js';
import type { NivelAutenticacion } from '../../domain/identity/ports.js';
export type { AccessRequirement, ActorContext };
export type { AccessMethod, AdminCapability, RouteGate, RouteRole } from '../../domain/identity/authorization.js';
/** Niveles de administrador de cada capacidad (§6.4), para declarar las rutas de /admin. */
export { levelsFor } from '../../domain/identity/authorization.js';

/** Resultado de autenticar: un actor con perfil, o una credencial válida todavía sin rol (D-33, Google). */
export type AuthenticationResult =
  | { kind: 'actor'; actor: ActorContext }
  | { kind: 'unregistered'; authId: string; aal: NivelAutenticacion };

export type Authenticate = (token: string) => Promise<AuthenticationResult>;
/** Lanza NoAutenticado si el token ya no está respaldado por una sesión activa en Auth (RS-04). */
export type CheckActiveSession = (token: string) => Promise<void>;

/**
 * Autoriza a un actor para una ruta (CP2.2): rol, nivel, aal2 y puertas de estado. Lanza Prohibido (403) si no puede.
 * Devuelve el contexto del actor, actualizado si se activó un responsable invitado (D-30).
 */
export type Authorize = (actor: ActorContext, requirement: AccessRequirement) => Promise<ActorContext>;
