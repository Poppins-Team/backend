import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  Conflict,
  InternalError,
  ValidationError,
  ExternalServiceUnavailable,
  type AppError,
} from '../../../shared/errors.js';
import type {
  AuthAdmin,
  CredentialChanges,
  AuthCredential,
  NewCredentialData,
} from '../../../domain/identity/ports.js';
import type { AppMetadata } from '../../../domain/identity/roles.js';

/** Suspensión indefinida (100 años): Supabase no tiene "para siempre". */
const SUSPENSION_DURATION = '876000h';

interface ErrorAuth {
  status?: number;
  code?: string;
  name?: string;
  message?: string;
}

/** Traduce errores de Supabase Auth sin propagar su texto al cliente. */
export function translateAuthError(e: unknown): AppError {
  const err = (typeof e === 'object' && e !== null ? e : {}) as ErrorAuth;
  const code = err.code ?? '';
  if (code === 'email_exists' || code === 'user_already_exists' || code === 'email_address_already_registered') {
    return new Conflict('El correo ya está en uso', 'email_in_use');
  }
  if (code === 'weak_password') {
    return new ValidationError('La contraseña no cumple la política', undefined, 'weak_password');
  }
  if (code === 'email_address_invalid' || code === 'validation_failed') {
    return new ValidationError('Los datos de la cuenta no son válidos', undefined, 'invalid_credential');
  }
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return new ExternalServiceUnavailable('El servicio de cuentas está saturado; intente más tarde', 'auth_overloaded', e);
  }
  if (err.status === undefined || err.status >= 500 || err.name === 'AuthRetryableFetchError' || err.name === 'TimeoutError' || err.name === 'AbortError') {
    return new ExternalServiceUnavailable('El servicio de cuentas no está disponible', 'auth_unavailable', e);
  }
  return new InternalError(undefined, undefined, e);
}

function toCredential(u: User): AuthCredential {
  const banned = (u as User & { banned_until?: string | null }).banned_until;
  const until = banned ? new Date(banned) : null;
  return {
    idAuth: u.id,
    email: u.email ?? '',
    confirmedEmail: Boolean(u.email_confirmed_at),
    appMetadata: cleanMetadata(u.app_metadata),
    suspendedUntil: until && until.getTime() > Date.now() ? until : null,
    providers: Array.isArray(u.app_metadata?.providers) ? (u.app_metadata.providers as string[]) : [],
  };
}

/** Solo las claves propias de Poppins (Supabase añade `provider` y `providers`). */
function cleanMetadata(m: Record<string, unknown> | undefined): AppMetadata {
  const r: AppMetadata = {};
  if (typeof m?.rol === 'string') r.rol = m.rol as AppMetadata['rol'];
  if (typeof m?.id_perfil === 'string') r.id_perfil = m.id_perfil;
  if (typeof m?.prueba === 'string') r.prueba = m.prueba;
  return r;
}

/** Adaptador de `AuthAdmin` sobre la API de administración de Supabase Auth (D-6). */
export class SupabaseAuthAdmin implements AuthAdmin {
  constructor(private readonly client: SupabaseClient) {}

  async create(input: NewCredentialData): Promise<{ idAuth: string }> {
    const { data, error } = await this.wrap(() =>
      this.client.auth.admin.createUser({
        email: input.email,
        ...(input.password !== undefined ? { password: input.password } : {}),
        email_confirm: input.confirmedEmail,
        app_metadata: { ...input.appMetadata },
      }),
    );
    if (error || !data.user) throw translateAuthError(error);
    return { idAuth: data.user.id };
  }

  async get(idAuth: string): Promise<AuthCredential | null> {
    const { data, error } = await this.wrap(() => this.client.auth.admin.getUserById(idAuth));
    if (error) {
      if (error.status === 404 || error.code === 'user_not_found') return null;
      throw translateAuthError(error);
    }
    return data.user ? toCredential(data.user) : null;
  }

  async update(idAuth: string, changes: CredentialChanges): Promise<void> {
    const attributes: Record<string, unknown> = {};
    if (changes.email !== undefined) {
      attributes.email = changes.email;
      // Un cambio hecho por el backend ya fue autorizado: no se pide confirmación por correo (D-32).
      attributes.email_confirm = true;
    }
    if (changes.password !== undefined) attributes.password = changes.password;
    if (changes.appMetadata !== undefined) attributes.app_metadata = { ...changes.appMetadata };
    if (Object.keys(attributes).length === 0) return;
    const { error } = await this.wrap(() => this.client.auth.admin.updateUserById(idAuth, attributes));
    if (error) throw translateAuthError(error);
  }

  async delete(idAuth: string): Promise<void> {
    const { error } = await this.wrap(() => this.client.auth.admin.deleteUser(idAuth));
    if (error && error.status !== 404 && error.code !== 'user_not_found') throw translateAuthError(error);
  }

  async sendPasswordSetup(email: string): Promise<void> {
    // Mismo camino que "olvidé mi contraseña" (D-1): Supabase envía su correo de recuperación con la Site URL.
    const { error } = await this.wrap(() => this.client.auth.resetPasswordForEmail(email));
    if (error) throw translateAuthError(error);
  }

  async suspend(idAuth: string): Promise<void> {
    const { error } = await this.wrap(() => this.client.auth.admin.updateUserById(idAuth, { ban_duration: SUSPENSION_DURATION }));
    if (error) throw translateAuthError(error);
  }

  async reactivate(idAuth: string): Promise<void> {
    const { error } = await this.wrap(() => this.client.auth.admin.updateUserById(idAuth, { ban_duration: 'none' }));
    if (error) throw translateAuthError(error);
  }

  async closeSessions(jwt: string, scope: 'global' | 'otras'): Promise<void> {
    // Un token cuya sesión ya no existe no tiene nada que cerrar. supabase-js a veces lo devuelve y a veces lo lanza
    // como AuthSessionMissingError (por ejemplo, después de un cambio de contraseña, que cierra todas las sesiones).
    const withoutSession = (e: { status?: number; name?: string; code?: string }) =>
      e.status === 401 || e.status === 403 || e.status === 404 || e.name === 'AuthSessionMissingError' || e.code === 'session_not_found';
    let error: { status?: number; name?: string; code?: string } | null;
    try {
      ({ error } = await this.client.auth.admin.signOut(jwt, scope === 'global' ? 'global' : 'others'));
    } catch (e) {
      if (withoutSession(e as { name?: string })) return;
      throw translateAuthError(e);
    }
    if (error && !withoutSession(error)) throw translateAuthError(error);
  }

  async activeSession(jwt: string): Promise<boolean> {
    const { data, error } = await this.wrap(() => this.client.auth.getUser(jwt));
    if (error) {
      if (error.status !== undefined && error.status >= 400 && error.status < 500) return false;
      throw translateAuthError(error);
    }
    return Boolean(data.user) && toCredential(data.user).suspendedUntil === null;
  }

  /** Errores lanzados (red, tiempo agotado) se traducen igual que los devueltos. */
  private async wrap<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (e) {
      throw translateAuthError(e);
    }
  }
}
