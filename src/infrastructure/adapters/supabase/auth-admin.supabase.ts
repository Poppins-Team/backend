import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  Conflicto,
  ErrorInterno,
  ErrorValidacion,
  ServicioExternoNoDisponible,
  type ErrorAplicacion,
} from '../../../shared/errors.js';
import type {
  AdministradorAuth,
  CambiosCredencial,
  CredencialAuth,
  DatosNuevaCredencial,
} from '../../../domain/identity/ports.js';
import type { MetadatosApp } from '../../../domain/identity/roles.js';

/** Suspensión indefinida (100 años): Supabase no tiene "para siempre". */
const DURACION_SUSPENSION = '876000h';

interface ErrorAuth {
  status?: number;
  code?: string;
  name?: string;
  message?: string;
}

/** Traduce errores de Supabase Auth sin propagar su texto al cliente. */
export function traducirErrorAuth(e: unknown): ErrorAplicacion {
  const err = (typeof e === 'object' && e !== null ? e : {}) as ErrorAuth;
  const codigo = err.code ?? '';
  if (codigo === 'email_exists' || codigo === 'user_already_exists' || codigo === 'email_address_already_registered') {
    return new Conflicto('El correo ya está en uso', 'correo_en_uso');
  }
  if (codigo === 'weak_password') {
    return new ErrorValidacion('La contraseña no cumple la política', undefined, 'contrasena_debil');
  }
  if (codigo === 'email_address_invalid' || codigo === 'validation_failed') {
    return new ErrorValidacion('Los datos de la cuenta no son válidos', undefined, 'credencial_invalida');
  }
  if (codigo === 'over_request_rate_limit' || codigo === 'over_email_send_rate_limit') {
    return new ServicioExternoNoDisponible('El servicio de cuentas está saturado; intente más tarde', 'auth_saturado', e);
  }
  if (err.status === undefined || err.status >= 500 || err.name === 'AuthRetryableFetchError' || err.name === 'TimeoutError' || err.name === 'AbortError') {
    return new ServicioExternoNoDisponible('El servicio de cuentas no está disponible', 'auth_no_disponible', e);
  }
  return new ErrorInterno(undefined, undefined, e);
}

function aCredencial(u: User): CredencialAuth {
  const baneado = (u as User & { banned_until?: string | null }).banned_until;
  const hasta = baneado ? new Date(baneado) : null;
  return {
    idAuth: u.id,
    correo: u.email ?? '',
    correoConfirmado: Boolean(u.email_confirmed_at),
    appMetadata: limpiarMetadatos(u.app_metadata),
    suspendidaHasta: hasta && hasta.getTime() > Date.now() ? hasta : null,
    proveedores: Array.isArray(u.app_metadata?.providers) ? (u.app_metadata.providers as string[]) : [],
  };
}

/** Solo las claves propias de Poppins (Supabase añade `provider` y `providers`). */
function limpiarMetadatos(m: Record<string, unknown> | undefined): MetadatosApp {
  const r: MetadatosApp = {};
  if (typeof m?.rol === 'string') r.rol = m.rol as MetadatosApp['rol'];
  if (typeof m?.id_perfil === 'string') r.id_perfil = m.id_perfil;
  if (typeof m?.prueba === 'string') r.prueba = m.prueba;
  return r;
}

/** Adaptador de `AdministradorAuth` sobre la API de administración de Supabase Auth (D-6). */
export class AdministradorAuthSupabase implements AdministradorAuth {
  constructor(private readonly cliente: SupabaseClient) {}

  async crear(datos: DatosNuevaCredencial): Promise<{ idAuth: string }> {
    const { data, error } = await this.envolver(() =>
      this.cliente.auth.admin.createUser({
        email: datos.correo,
        password: datos.contrasena,
        email_confirm: datos.correoConfirmado,
        app_metadata: { ...datos.appMetadata },
      }),
    );
    if (error || !data.user) throw traducirErrorAuth(error);
    return { idAuth: data.user.id };
  }

  async obtener(idAuth: string): Promise<CredencialAuth | null> {
    const { data, error } = await this.envolver(() => this.cliente.auth.admin.getUserById(idAuth));
    if (error) {
      if (error.status === 404 || error.code === 'user_not_found') return null;
      throw traducirErrorAuth(error);
    }
    return data.user ? aCredencial(data.user) : null;
  }

  async actualizar(idAuth: string, cambios: CambiosCredencial): Promise<void> {
    const atributos: Record<string, unknown> = {};
    if (cambios.correo !== undefined) {
      atributos.email = cambios.correo;
      // Un cambio hecho por el backend ya fue autorizado: no se pide confirmación por correo (D-32).
      atributos.email_confirm = true;
    }
    if (cambios.contrasena !== undefined) atributos.password = cambios.contrasena;
    if (cambios.appMetadata !== undefined) atributos.app_metadata = { ...cambios.appMetadata };
    if (Object.keys(atributos).length === 0) return;
    const { error } = await this.envolver(() => this.cliente.auth.admin.updateUserById(idAuth, atributos));
    if (error) throw traducirErrorAuth(error);
  }

  async eliminar(idAuth: string): Promise<void> {
    const { error } = await this.envolver(() => this.cliente.auth.admin.deleteUser(idAuth));
    if (error && error.status !== 404 && error.code !== 'user_not_found') throw traducirErrorAuth(error);
  }

  async suspender(idAuth: string): Promise<void> {
    const { error } = await this.envolver(() => this.cliente.auth.admin.updateUserById(idAuth, { ban_duration: DURACION_SUSPENSION }));
    if (error) throw traducirErrorAuth(error);
  }

  async reactivar(idAuth: string): Promise<void> {
    const { error } = await this.envolver(() => this.cliente.auth.admin.updateUserById(idAuth, { ban_duration: 'none' }));
    if (error) throw traducirErrorAuth(error);
  }

  async cerrarSesiones(jwt: string, alcance: 'global' | 'otras'): Promise<void> {
    // Un token cuya sesión ya no existe no tiene nada que cerrar. supabase-js a veces lo devuelve y a veces lo lanza
    // como AuthSessionMissingError (por ejemplo, después de un cambio de contraseña, que cierra todas las sesiones).
    const sinSesion = (e: { status?: number; name?: string; code?: string }) =>
      e.status === 401 || e.status === 403 || e.status === 404 || e.name === 'AuthSessionMissingError' || e.code === 'session_not_found';
    let error: { status?: number; name?: string; code?: string } | null;
    try {
      ({ error } = await this.cliente.auth.admin.signOut(jwt, alcance === 'global' ? 'global' : 'others'));
    } catch (e) {
      if (sinSesion(e as { name?: string })) return;
      throw traducirErrorAuth(e);
    }
    if (error && !sinSesion(error)) throw traducirErrorAuth(error);
  }

  async sesionActiva(jwt: string): Promise<boolean> {
    const { data, error } = await this.envolver(() => this.cliente.auth.getUser(jwt));
    if (error) {
      if (error.status !== undefined && error.status >= 400 && error.status < 500) return false;
      throw traducirErrorAuth(error);
    }
    return Boolean(data.user) && aCredencial(data.user).suspendidaHasta === null;
  }

  /** Errores lanzados (red, tiempo agotado) se traducen igual que los devueltos. */
  private async envolver<T>(llamada: () => Promise<T>): Promise<T> {
    try {
      return await llamada();
    } catch (e) {
      throw traducirErrorAuth(e);
    }
  }
}
