import type { MetadatosApp } from './roles.js';

/** Credencial tal como la ve Supabase Auth. */
export interface CredencialAuth {
  idAuth: string;
  correo: string;
  correoConfirmado: boolean;
  appMetadata: MetadatosApp;
  /** Fecha hasta la que está suspendida, o null si no lo está. */
  suspendidaHasta: Date | null;
  /** Proveedores con los que inició sesión (`email`, `google`…). */
  proveedores: string[];
}

export interface DatosNuevaCredencial {
  correo: string;
  contrasena: string;
  correoConfirmado: boolean;
  appMetadata: MetadatosApp;
}

export interface CambiosCredencial {
  correo?: string;
  contrasena?: string;
  /** Reemplaza `app_metadata` completo (Supabase lo fusiona por claves; se envían todas las claves). */
  appMetadata?: MetadatosApp;
}

/**
 * Puerto `AdministradorAuth` (§5.4): gestión de credenciales con la llave de administración de Auth. Errores:
 * - `Conflicto('correo_en_uso')` si el correo ya existe (el caso de uso decide qué mensaje ve el cliente, RS-01);
 * - `ErrorValidacion('contrasena_debil')` si Auth rechaza la contraseña;
 * - `ServicioExternoNoDisponible` si Auth no responde (falla cerrada).
 */
export interface AdministradorAuth {
  crear(datos: DatosNuevaCredencial): Promise<{ idAuth: string }>;
  obtener(idAuth: string): Promise<CredencialAuth | null>;
  actualizar(idAuth: string, cambios: CambiosCredencial): Promise<void>;
  eliminar(idAuth: string): Promise<void>;
  /** Suspende la credencial (`ban_duration`): no puede iniciar sesión ni renovar tokens. */
  suspender(idAuth: string): Promise<void>;
  reactivar(idAuth: string): Promise<void>;
  /** Cierra las sesiones del dueño de `jwt`: todas (`global`) o todas menos la actual (`otras`) (RS-03). */
  cerrarSesiones(jwt: string, alcance: 'global' | 'otras'): Promise<void>;
  /**
   * Consulta la sesión real contra Auth (RS-04): `true` si el token sigue respaldado por una sesión activa de una
   * cuenta no suspendida. Un token válido por firma pero de una cuenta suspendida o cerrada da `false`.
   */
  sesionActiva(jwt: string): Promise<boolean>;
}

export type NivelAutenticacion = 'aal1' | 'aal2';

/** Resultado de verificar un JWT de Supabase (firma, expiración, audiencia y emisor). */
export interface TokenVerificado {
  idAuth: string;
  aal: NivelAutenticacion;
  appMetadata: MetadatosApp;
  idSesion: string | null;
  expira: Date;
}

/**
 * Puerto `VerificadorToken` (§5.4). Lanza `NoAutenticado` si el token no es válido (firma, `exp`, `aud`, `iss`,
 * algoritmo) y `ServicioExternoNoDisponible` si no se pueden obtener las llaves públicas.
 */
export interface VerificadorToken {
  verificar(token: string): Promise<TokenVerificado>;
}
