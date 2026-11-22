import type { ActorContext } from '../../domain/identity/actor.js';
import type { NivelAutenticacion } from '../../domain/identity/ports.js';
export type { ActorContext };

/** Resultado de autenticar: un actor con perfil, o una credencial válida todavía sin rol (D-33, Google). */
export type AuthenticationResult =
  | { kind: 'actor'; actor: ActorContext }
  | { kind: 'unregistered'; authId: string; aal: NivelAutenticacion };

export type Authenticate = (token: string) => Promise<AuthenticationResult>;
/** Lanza NoAutenticado si el token ya no está respaldado por una sesión activa en Auth (RS-04). */
export type CheckActiveSession = (token: string) => Promise<void>;
