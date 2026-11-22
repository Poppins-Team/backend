import { randomUUID } from 'node:crypto';
import type { AdministradorAuth } from '../../src/domain/identity/ports.js';

/**
 * Creación del primer superadmin (§6.1, CP1.5). No hay ruta HTTP para esto: solo este script, que corre Randy.
 * 1. Revisa que M-001 (consentimiento) y M-002 (nivel superadmin) estén aplicadas.
 * 2. Se niega si ya existe un superadmin.
 * 3. Crea la credencial en Auth con `app_metadata = { rol: 'administrador', id_perfil }` (D-20).
 * 4. En una transacción: vuelve a comprobar (con bloqueo) que no haya superadmin, crea el perfil y el consentimiento.
 * 5. Si el paso 4 falla, borra la credencial del paso 3 (compensación).
 */

export interface SuperadminInput {
  email: string;
  password: string;
  firstNames: string;
  lastNames: string;
  policyVersion: string;
}

export interface SuperadminProfile {
  adminId: string;
  authId: string;
  email: string;
  firstNames: string;
  lastNames: string;
  policyVersion: string;
}

export interface SuperadminStore {
  /** Lo que falta en la base para poder crear el superadmin (vacío si está todo). */
  missingMigrations(): Promise<string[]>;
  superadminExists(): Promise<boolean>;
  /** Transacción con bloqueo: lanza `SuperadminAlreadyExistsError` si otro superadmin apareció entre tanto. */
  insertProfile(profile: SuperadminProfile): Promise<void>;
}

export class SuperadminAlreadyExistsError extends Error {
  constructor() {
    super('Ya existe un superadmin; este script se niega a crear otro.');
  }
}

export class InvalidSuperadminInputError extends Error {}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Para la cuenta de mayor privilegio se pide más que el mínimo de RS-02: 12 caracteres con letras y números. */
export function validateSuperadminInput(input: SuperadminInput): string[] {
  const problems: string[] = [];
  if (!EMAIL.test(input.email.trim())) problems.push('El correo no es válido.');
  if (input.password.length < 12 || !/[A-Za-z]/.test(input.password) || !/\d/.test(input.password)) {
    problems.push('La contraseña necesita al menos 12 caracteres, con letras y números.');
  }
  if (input.firstNames.trim() === '') problems.push('Faltan los nombres.');
  if (input.lastNames.trim() === '') problems.push('Faltan los apellidos.');
  if (input.policyVersion.trim() === '') problems.push('Falta la versión de la política aceptada.');
  return problems;
}

export async function createSuperadmin(
  input: SuperadminInput,
  deps: { auth: AdministradorAuth; store: SuperadminStore; newId?: () => string },
): Promise<{ adminId: string; authId: string }> {
  const problems = validateSuperadminInput(input);
  if (problems.length > 0) throw new InvalidSuperadminInputError(problems.join(' '));

  const missing = await deps.store.missingMigrations();
  if (missing.length > 0) {
    throw new Error(`Antes hay que aplicar: ${missing.join(', ')} (ver docs/supabase-setup.md).`);
  }
  if (await deps.store.superadminExists()) throw new SuperadminAlreadyExistsError();

  const adminId = (deps.newId ?? randomUUID)();
  const email = input.email.trim().toLowerCase();
  const { idAuth } = await deps.auth.crear({
    correo: email,
    contrasena: input.password,
    correoConfirmado: true,
    appMetadata: { rol: 'administrador', id_perfil: adminId },
  });

  try {
    await deps.store.insertProfile({
      adminId, authId: idAuth, email,
      firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(), policyVersion: input.policyVersion.trim(),
    });
  } catch (e) {
    await deps.auth.eliminar(idAuth);
    throw e;
  }
  return { adminId, authId: idAuth };
}
