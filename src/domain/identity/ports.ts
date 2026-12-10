import type { AppMetadata } from './roles.js';

/** Credencial tal como la ve Supabase Auth. */
export interface AuthCredential {
  idAuth: string;
  email: string;
  confirmedEmail: boolean;
  appMetadata: AppMetadata;
  /** Fecha hasta la que está suspendida, o null si no lo está. */
  suspendedUntil: Date | null;
  /** Proveedores con los que inició sesión (`email`, `google`…). */
  providers: string[];
}

export interface NewCredentialData {
  email: string;
  /** Sin contraseña (BACKEND-3 D-1): la persona la fija con el correo de `sendPasswordSetup`. */
  password?: string;
  confirmedEmail: boolean;
  appMetadata: AppMetadata;
}

export interface CredentialChanges {
  email?: string;
  password?: string;
  /** Reemplaza `app_metadata` completo (Supabase lo fusiona por claves; se envían todas las claves). */
  appMetadata?: AppMetadata;
}

/**
 * Puerto `AuthAdmin` (§5.4): gestión de credenciales con la llave de administración de Auth. Errores:
 * - `Conflict('correo_en_uso')` si el correo ya existe (el caso de uso decide qué mensaje ve el cliente, RS-01);
 * - `ValidationError('contrasena_debil')` si Auth rechaza la contraseña;
 * - `ExternalServiceUnavailable` si Auth no responde (falla cerrada).
 */
export interface AuthAdmin {
  create(data: NewCredentialData): Promise<{ idAuth: string }>;
  get(idAuth: string): Promise<AuthCredential | null>;
  update(idAuth: string, changes: CredentialChanges): Promise<void>;
  delete(idAuth: string): Promise<void>;
  /**
   * BACKEND-3 D-1: envía el correo de Supabase Auth para fijar la contraseña. Es el mismo correo y el mismo enlace que
   * la recuperación (plantilla *Reset Password*, página `/cuenta/restablecer` del portal).
   */
  sendPasswordSetup(email: string): Promise<void>;
  /** Suspende la credencial (`ban_duration`): no puede iniciar sesión ni renovar tokens. */
  suspend(idAuth: string): Promise<void>;
  reactivate(idAuth: string): Promise<void>;
  /** Cierra las sesiones del dueño de `jwt`: todas (`global`) o todas menos la actual (`otras`) (RS-03). */
  closeSessions(jwt: string, scope: 'global' | 'otras'): Promise<void>;
  /**
   * Consulta la sesión real contra Auth (RS-04): `true` si el token sigue respaldado por una sesión activa de una
   * cuenta no suspendida. Un token válido por firma pero de una cuenta suspendida o cerrada da `false`.
   */
  activeSession(jwt: string): Promise<boolean>;
}

export type AuthLevel = 'aal1' | 'aal2';

/** Resultado de verificar un JWT de Supabase (firma, expiración, audiencia y emisor). */
export interface VerifiedToken {
  idAuth: string;
  aal: AuthLevel;
  appMetadata: AppMetadata;
  sessionId: string | null;
  expiresAt: Date;
}

/**
 * Puerto `TokenVerifier` (§5.4). Lanza `Unauthenticated` si el token no es válido (firma, `exp`, `aud`, `iss`,
 * algoritmo) y `ExternalServiceUnavailable` si no se pueden obtener las llaves públicas.
 */
export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken>;
}

/** Rectángulo de República Dominicana: las coordenadas fuera de él se rechazan (DC-7, M-008). */
export const DR_BOUNDS = { latMin: 17.3, latMax: 20.0, lngMin: -72.1, lngMax: -68.2 } as const;

export function isInDominicanRepublic(point: { latitude: number; longitude: number }): boolean {
  return point.latitude >= DR_BOUNDS.latMin && point.latitude <= DR_BOUNDS.latMax
    && point.longitude >= DR_BOUNDS.lngMin && point.longitude <= DR_BOUNDS.lngMax;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/** Calle, sector y ciudad sugeridos para un punto; cada parte es nula si el servicio no la encontró. */
export interface SuggestedAddress {
  street: string | null;
  sector: string | null;
  city: string | null;
}

/**
 * Puerto `GeocodingService` (§5.4, CO-8): convierte una dirección en coordenadas y un punto en una dirección sugerida.
 * Nunca lanza: devuelve `null` si no hay credenciales, el servicio falla, tarda más de 5 s o no encuentra nada
 * (la dirección se guarda entonces sin coordenadas).
 */
export interface GeocodingService {
  geocode(address: { street: string; sector: string; city: string }): Promise<GeoPoint | null>;
  reverse(point: GeoPoint): Promise<SuggestedAddress | null>;
}
