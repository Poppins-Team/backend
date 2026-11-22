import { describe, expect, it } from 'vitest';
import {
  createSuperadmin, InvalidSuperadminInputError, SuperadminAlreadyExistsError,
  type SuperadminInput, type SuperadminProfile, type SuperadminStore,
} from '../../../scripts/support/superadmin.js';
import { AdministradorAuthMemoria } from '../../support/doubles/in-memory-auth-admin.js';

/** `create-superadmin` con dobles: Auth en memoria y un almacén falso (CP1.5, paso 4). */
const VALID: SuperadminInput = {
  email: '  Randy@Poppins.Example ', password: 'Clave-segura-2026', firstNames: 'Randy', lastNames: 'Admin', policyVersion: '1.0', // gitleaks:allow (ficticia)
};

/** Credenciales vivas: las creadas menos las borradas (el doble anota cada llamada). */
function liveAccounts(auth: AdministradorAuthMemoria): number {
  return auth.llamadas.filter((c) => c === 'crear').length - auth.llamadas.filter((c) => c === 'eliminar').length;
}

function fakeStore(options: { missing?: string[]; exists?: boolean; failInsert?: Error } = {}) {
  const inserted: SuperadminProfile[] = [];
  const store: SuperadminStore = {
    missingMigrations: async () => options.missing ?? [],
    superadminExists: async () => options.exists ?? false,
    insertProfile: async (p) => {
      if (options.failInsert) throw options.failInsert;
      inserted.push(p);
    },
  };
  return { store, inserted };
}

describe('create-superadmin', () => {
  it('PR-15-015 · crea la credencial con app_metadata { rol: administrador, id_perfil } y el perfil con su consentimiento [§6.1, D-20, RN-14]', async () => {
    const auth = new AdministradorAuthMemoria();
    const { store, inserted } = fakeStore();
    const { adminId, authId } = await createSuperadmin(VALID, { auth, store, newId: () => '00000000-0000-4000-8000-000000000001' });

    expect(adminId).toBe('00000000-0000-4000-8000-000000000001');
    const credential = await auth.obtener(authId);
    expect(credential?.correo).toBe('randy@poppins.example');
    expect(credential?.correoConfirmado).toBe(true);
    expect(credential?.appMetadata).toEqual({ rol: 'administrador', id_perfil: adminId });
    expect(inserted).toEqual([{
      adminId, authId, email: 'randy@poppins.example', firstNames: 'Randy', lastNames: 'Admin', policyVersion: '1.0',
    }]);
  });

  it('PR-15-016 · se niega si ya existe un superadmin o si faltan M-001/M-002, sin crear credenciales [§6.1, D-21]', async () => {
    const auth = new AdministradorAuthMemoria();
    await expect(createSuperadmin(VALID, { auth, store: fakeStore({ exists: true }).store }))
      .rejects.toBeInstanceOf(SuperadminAlreadyExistsError);
    await expect(createSuperadmin(VALID, { auth, store: fakeStore({ missing: ['M-002 (nivel superadmin)'] }).store }))
      .rejects.toThrow(/M-002/);
    expect(liveAccounts(auth)).toBe(0);
  });

  it('PR-15-017 · si el perfil no se puede crear (otro superadmin apareció o falla la base), borra la credencial creada [§6.1]', async () => {
    const auth = new AdministradorAuthMemoria();
    await expect(createSuperadmin(VALID, { auth, store: fakeStore({ failInsert: new SuperadminAlreadyExistsError() }).store }))
      .rejects.toBeInstanceOf(SuperadminAlreadyExistsError);
    await expect(createSuperadmin(VALID, { auth, store: fakeStore({ failInsert: new Error('conexión perdida') }).store }))
      .rejects.toThrow(/conexión perdida/);
    expect(liveAccounts(auth)).toBe(0);
  });

  it('PR-15-018 · rechaza correo inválido, contraseña de menos de 12 caracteres o sin letras y números, y campos vacíos [RS-02]', async () => {
    const auth = new AdministradorAuthMemoria();
    const cases: Partial<SuperadminInput>[] = [
      { email: 'no-es-correo' }, { password: 'Corta-1' }, { password: 'solamenteletras' }, { password: '123456789012' },
      { firstNames: ' ' }, { lastNames: '' }, { policyVersion: '' },
    ];
    for (const c of cases) {
      await expect(createSuperadmin({ ...VALID, ...c }, { auth, store: fakeStore().store }))
        .rejects.toBeInstanceOf(InvalidSuperadminInputError);
    }
    expect(liveAccounts(auth)).toBe(0);
  });
});
