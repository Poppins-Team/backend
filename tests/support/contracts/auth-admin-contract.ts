import { expect, it } from 'vitest';
import { Conflict } from '../../../src/shared/errors.js';
import type { AuthAdmin } from '../../../src/domain/identity/ports.js';
import { newRunId } from '../test-run.js';

export interface AuthContractEnvironment {
  auth: AuthAdmin;
  /** Inicia sesión con correo y contraseña y devuelve el token de acceso. */
  startSession(email: string, password: string): Promise<string>;
  /** Registra una credencial creada para borrarla al final aunque la prueba falle. */
  note(idAuth: string): void;
}

export interface AuthContractIds {
  createAndGet: string;
  duplicate: string;
  changesAndSuspension: string;
  sessions: string;
  delete: string;
}

let sequence = 0;
/** Correo de prueba marcado (§8.1): `<rol>.<n>.<ID_CORRIDA>@pruebas.poppins.invalid`. */
export function testEmail(role: string): string {
  sequence++;
  return `${role}.${sequence}.${newRunId()}@pruebas.poppins.invalid`.toLowerCase();
}

const PASSWORD = 'Clave-Prueba-2026'; // gitleaks:allow (contraseña ficticia de prueba)

/**
 * Contrato de `AdministradorAuth`. La misma batería corre contra el doble en memoria (unitarias) y contra Supabase
 * Auth real (integración); así el doble se comporta como el adaptador real.
 */
export function authAdminContract(environment: () => AuthContractEnvironment, ids: AuthContractIds): void {
  const create = async (role = 'hogar') => {
    const { auth, note } = environment();
    const email = testEmail(role);
    const { idAuth } = await auth.create({
      email, password: PASSWORD, confirmedEmail: true, appMetadata: { rol: 'hogar', prueba: newRunId() },
    });
    note(idAuth);
    return { idAuth, correo: email };
  };

  it(`${ids.createAndGet} · crear una credencial con app_metadata y leerla de vuelta; un id inexistente da null [RS-06, D-20]`, async () => {
    const { auth } = environment();
    const { idAuth, correo: email } = await create();
    const c = await auth.get(idAuth);
    expect(c).not.toBeNull();
    expect(c?.email).toBe(email);
    expect(c?.confirmedEmail).toBe(true);
    expect(c?.appMetadata).toEqual({ rol: 'hogar', prueba: newRunId() });
    expect(c?.suspendedUntil).toBeNull();
    expect(await auth.get('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it(`${ids.duplicate} · un correo repetido responde Conflicto correo_en_uso [RS-01]`, async () => {
    const { auth } = environment();
    const { correo: email } = await create();
    let error: unknown;
    try {
      await auth.create({ email, password: PASSWORD, confirmedEmail: true, appMetadata: { prueba: newRunId() } });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Conflict);
    expect((error as Conflict).code).toBe('email_in_use');
  });

  it(`${ids.changesAndSuspension} · actualizar correo y app_metadata, suspender y reactivar [RS-04, D-20, D-22]`, async () => {
    const { auth } = environment();
    const { idAuth } = await create();
    const newEmail = testEmail('cambio');
    await auth.update(idAuth, { email: newEmail, appMetadata: { rol: 'personal', id_perfil: 'p-1', prueba: newRunId() } });
    let c = await auth.get(idAuth);
    expect(c?.email).toBe(newEmail);
    expect(c?.appMetadata).toEqual({ rol: 'personal', id_perfil: 'p-1', prueba: newRunId() });

    await auth.suspend(idAuth);
    c = await auth.get(idAuth);
    expect(c?.suspendedUntil).toBeInstanceOf(Date);

    await auth.reactivate(idAuth);
    c = await auth.get(idAuth);
    expect(c?.suspendedUntil).toBeNull();
  });

  it(`${ids.sessions} · la sesión real deja de valer al suspender la cuenta y al cerrar las sesiones [RS-04, RS-03, S18]`, async () => {
    const { auth, startSession } = environment();
    const { idAuth, correo: email } = await create();

    const t1 = await startSession(email, PASSWORD);
    expect(await auth.activeSession(t1)).toBe(true);

    await auth.suspend(idAuth);
    expect(await auth.activeSession(t1)).toBe(false);
    await auth.reactivate(idAuth);

    const t2 = await startSession(email, PASSWORD);
    const t3 = await startSession(email, PASSWORD);
    await auth.closeSessions(t3, 'otras');
    expect(await auth.activeSession(t2)).toBe(false);
    expect(await auth.activeSession(t3)).toBe(true);

    await auth.closeSessions(t3, 'global');
    expect(await auth.activeSession(t3)).toBe(false);
  });

  it(`${ids.delete} · eliminar borra la credencial y repetirlo no falla [D-22]`, async () => {
    const { auth } = environment();
    const { idAuth } = await create();
    await auth.delete(idAuth);
    expect(await auth.get(idAuth)).toBeNull();
    await auth.delete(idAuth);
  });
}
