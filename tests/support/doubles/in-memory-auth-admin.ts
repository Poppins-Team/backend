import { randomUUID } from 'node:crypto';
import { Conflict, ValidationError } from '../../../src/shared/errors.js';
import type {
  AuthAdmin,
  CredentialChanges,
  AuthCredential,
  NewCredentialData,
} from '../../../src/domain/identity/ports.js';

interface Account {
  credential: AuthCredential;
  /** null: cuenta creada sin contraseña (BACKEND-3 D-1) hasta que la persona la fije. */
  password: string | null;
  sessions: Set<string>;
}

/** Doble en memoria de `AuthAdmin` con la misma semántica que el adaptador de Supabase. */
export class InMemoryAuthAdmin implements AuthAdmin {
  private readonly accounts = new Map<string, Account>();
  /** Llamadas por operación, para verificar compensaciones en las pruebas. */
  readonly calls: string[] = [];
  /** Si se fija, la próxima operación con ese nombre lanza este error (para simular caídas). */
  failIn: { operation: string; error: Error } | null = null;

  async create(data: NewCredentialData): Promise<{ idAuth: string }> {
    this.record('create');
    const email = data.email.toLowerCase();
    if ([...this.accounts.values()].some((c) => c.credential.email === email)) {
      throw new Conflict('El correo ya está en uso', 'email_in_use');
    }
    if (data.password !== undefined && data.password.length < 8) throw new ValidationError('La contraseña no cumple la política', undefined, 'weak_password');
    const idAuth = randomUUID();
    this.accounts.set(idAuth, {
      credential: {
        idAuth, email, confirmedEmail: data.confirmedEmail, appMetadata: { ...data.appMetadata }, suspendedUntil: null, providers: ['email'],
      },
      password: data.password ?? null,
      sessions: new Set(),
    });
    return { idAuth };
  }

  /** Correos para fijar la contraseña que "envió" Auth (BACKEND-3 D-1). */
  readonly passwordSetupEmails: string[] = [];

  async sendPasswordSetup(email: string): Promise<void> {
    this.record('sendPasswordSetup');
    this.passwordSetupEmails.push(email.toLowerCase());
  }

  async get(idAuth: string): Promise<AuthCredential | null> {
    this.record('get');
    const c = this.accounts.get(idAuth);
    return c ? { ...c.credential, appMetadata: { ...c.credential.appMetadata } } : null;
  }

  async update(idAuth: string, changes: CredentialChanges): Promise<void> {
    this.record('update');
    const c = this.require(idAuth);
    if (changes.email !== undefined) {
      const email = changes.email.toLowerCase();
      if ([...this.accounts.values()].some((o) => o !== c && o.credential.email === email)) {
        throw new Conflict('El correo ya está en uso', 'email_in_use');
      }
      c.credential.email = email;
      c.credential.confirmedEmail = true;
    }
    if (changes.password !== undefined) c.password = changes.password;
    if (changes.appMetadata !== undefined) c.credential.appMetadata = { ...changes.appMetadata };
  }

  async delete(idAuth: string): Promise<void> {
    this.record('delete');
    this.accounts.delete(idAuth);
  }

  async suspend(idAuth: string): Promise<void> {
    this.record('suspend');
    this.require(idAuth).credential.suspendedUntil = new Date(Date.now() + 100 * 365 * 24 * 3600_000);
  }

  async reactivate(idAuth: string): Promise<void> {
    this.record('reactivate');
    this.require(idAuth).credential.suspendedUntil = null;
  }

  async closeSessions(jwt: string, scope: 'global' | 'otras'): Promise<void> {
    this.record('closeSessions');
    const c = this.accountOfSession(jwt);
    if (!c) return;
    for (const s of [...c.sessions]) if (scope === 'global' || s !== jwt) c.sessions.delete(s);
  }

  async activeSession(jwt: string): Promise<boolean> {
    this.record('activeSession');
    const c = this.accountOfSession(jwt);
    return Boolean(c) && c?.credential.suspendedUntil === null;
  }

  // ---- control de pruebas

  /** Equivale a iniciar sesión con correo y contraseña: devuelve un token opaco de sesión. */
  async startSession(email: string, password: string): Promise<string> {
    const c = [...this.accounts.values()].find((x) => x.credential.email === email.toLowerCase());
    if (!c || c.password !== password || c.credential.suspendedUntil) throw new Error('credenciales inválidas');
    const token = `sesion-${randomUUID()}`;
    c.sessions.add(token);
    return token;
  }

  private accountOfSession(jwt: string): Account | undefined {
    return [...this.accounts.values()].find((c) => c.sessions.has(jwt));
  }

  private require(idAuth: string): Account {
    const c = this.accounts.get(idAuth);
    if (!c) throw new Error('usuario inexistente');
    return c;
  }

  private record(operation: string): void {
    this.calls.push(operation);
    if (this.failIn?.operation === operation) {
      const { error } = this.failIn;
      this.failIn = null;
      throw error;
    }
  }
}
