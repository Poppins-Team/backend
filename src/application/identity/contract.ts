import type { ActorContext } from '../../domain/identity/actor.js';
import type { AccessRequirement } from '../../domain/identity/authorization.js';
import type { NivelAutenticacion } from '../../domain/identity/ports.js';
import type { NivelAdmin, Rol } from '../../domain/identity/roles.js';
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

/** Referencia a una cuenta: rol y id de su fila de perfil. */
export interface AccountRef {
  role: Rol;
  profileId: string;
}

export interface CreateAccountInput {
  role: Rol;
  email: string;
  password: string;
  firstNames: string;
  lastNames: string;
  /** Versión de la política de privacidad aceptada: sin consentimiento no hay cuenta (RN-14). */
  policyVersion: string;
  /** Administrador nuevo. */
  level?: NivelAdmin;
  /** Personal nuevo: su zona de cobertura en la empresa del responsable. */
  zoneId?: string;
}

export interface CredentialChanges {
  email?: string;
  password?: string;
}

/** Servicio de cuentas (CP2.3): jerarquía de §6.2 y comportamiento de §6.3. */
export interface AccountService {
  create(actor: ActorContext, input: CreateAccountInput): Promise<{ authId: string; profileId: string }>;
  /** `PATCH /yo/credenciales`: el propio correo o contraseña, cualquier rol activo. */
  updateOwnCredentials(actor: ActorContext, accessToken: string, changes: CredentialChanges): Promise<void>;
  editCredentials(actor: ActorContext, target: AccountRef, changes: CredentialChanges): Promise<void>;
  suspend(actor: ActorContext, target: AccountRef): Promise<void>;
  reactivate(actor: ActorContext, target: AccountRef): Promise<void>;
  /** D-22: borra si no hay historial; si lo hay, anonimiza y suspende. Siempre borra la credencial. */
  remove(actor: ActorContext, target: AccountRef): Promise<{ outcome: 'deleted' | 'anonymized' }>;
  /** `POST /yo/cerrar-sesiones` (RS-03). */
  closeSessions(actor: ActorContext, accessToken: string, scope: 'global' | 'otras'): Promise<void>;
}
