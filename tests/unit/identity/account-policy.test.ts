import { describe, expect, it } from 'vitest';
import { ACCOUNT_ACTIONS, canManageAccount, passwordMeetsPolicy, type AccountAction, type AccountTarget } from '../../../src/domain/identity/account-policy.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';

/**
 * Tabla de verdad de la jerarquía (§6.2) con TODAS las combinaciones actor × acción × objetivo, incluido el actor
 * sobre sí mismo. La tabla esperada está escrita aquí a partir de §6.2, no derivada del código.
 */
const A = '00000000-0000-4000-8000-00000000000a';
const MY_CO = '00000000-0000-4000-8000-0000000000c1';
const OTHER_CO = '00000000-0000-4000-8000-0000000000c2';

const ACTORS: Record<string, ActorContext> = {
  superadmin: { authId: A, role: 'administrador', profileId: A, aal: 'aal2', accountStatus: 'active', level: 'superadmin' },
  operaciones: { authId: A, role: 'administrador', profileId: A, aal: 'aal2', accountStatus: 'active', level: 'operaciones' },
  soporte: { authId: A, role: 'administrador', profileId: A, aal: 'aal2', accountStatus: 'active', level: 'soporte' },
  finanzas: { authId: A, role: 'administrador', profileId: A, aal: 'aal2', accountStatus: 'active', level: 'finanzas' },
  responsable: { authId: A, role: 'responsable', profileId: A, aal: 'aal1', accountStatus: 'active', companyId: MY_CO, companyStatus: 'certified' },
  responsable_empresa_pendiente: { authId: A, role: 'responsable', profileId: A, aal: 'aal1', accountStatus: 'active', companyId: MY_CO, companyStatus: 'pending' },
  responsable_invitado: { authId: A, role: 'responsable', profileId: A, aal: 'aal1', accountStatus: 'invited', companyId: MY_CO, companyStatus: 'certified' },
  personal: { authId: A, role: 'personal', profileId: A, aal: 'aal1', accountStatus: 'active', companyId: MY_CO, companyStatus: 'certified', verificationStatus: 'verified' },
  hogar: { authId: A, role: 'hogar', profileId: A, aal: 'aal1', accountStatus: 'active' },
};

const TARGETS: Record<string, AccountTarget> = {
  hogar: { role: 'hogar' },
  responsable_mi_empresa: { role: 'responsable', companyId: MY_CO },
  responsable_otra_empresa: { role: 'responsable', companyId: OTHER_CO },
  personal_mi_empresa: { role: 'personal', companyId: MY_CO },
  personal_otra_empresa: { role: 'personal', companyId: OTHER_CO },
  admin_superadmin: { role: 'administrador', level: 'superadmin' },
  admin_operaciones: { role: 'administrador', level: 'operaciones' },
  admin_soporte: { role: 'administrador', level: 'soporte' },
  admin_finanzas: { role: 'administrador', level: 'finanzas' },
  admin_sin_nivel: { role: 'administrador' },
};

const NON_ADMIN = ['hogar', 'responsable_mi_empresa', 'responsable_otra_empresa', 'personal_mi_empresa', 'personal_otra_empresa'];
const ADMINS_NOT_SUPER = ['admin_operaciones', 'admin_soporte', 'admin_finanzas'];
const NONE: Record<AccountAction, string[]> = { create: [], edit_credentials: [], suspend: [], reactivate: [], delete: [] };

/** Objetivos permitidos por actor y acción (§6.2). Todo lo que no está aquí se niega. */
const EXPECTED: Record<string, Record<AccountAction, string[]>> = {
  // BACKEND-3 D-1 (G3 a G5): superadmin y operaciones dan de alta hogares, responsables y personal de cualquier empresa.
  superadmin: {
    create: [...NON_ADMIN, ...ADMINS_NOT_SUPER],
    edit_credentials: [...NON_ADMIN, 'admin_superadmin', ...ADMINS_NOT_SUPER],
    suspend: [...NON_ADMIN, ...ADMINS_NOT_SUPER],
    reactivate: [...NON_ADMIN, ...ADMINS_NOT_SUPER],
    delete: [...NON_ADMIN, ...ADMINS_NOT_SUPER],
  },
  operaciones: { create: NON_ADMIN, edit_credentials: NON_ADMIN, suspend: NON_ADMIN, reactivate: NON_ADMIN, delete: NON_ADMIN },
  soporte: NONE,
  finanzas: NONE,
  responsable: {
    create: ['responsable_mi_empresa', 'personal_mi_empresa'],
    edit_credentials: ['personal_mi_empresa'],
    suspend: ['personal_mi_empresa'],
    reactivate: ['personal_mi_empresa'],
    delete: ['personal_mi_empresa'],
  },
  responsable_empresa_pendiente: NONE,
  responsable_invitado: NONE,
  personal: NONE,
  hogar: NONE,
};

/** El propio actor como objetivo: la jerarquía también se aplica (solo el superadmin se edita a sí mismo). */
const SELF: Record<string, { target: AccountTarget; allowed: AccountAction[] }> = {
  superadmin: { target: { role: 'administrador', level: 'superadmin' }, allowed: ['edit_credentials'] },
  operaciones: { target: { role: 'administrador', level: 'operaciones' }, allowed: [] },
  soporte: { target: { role: 'administrador', level: 'soporte' }, allowed: [] },
  finanzas: { target: { role: 'administrador', level: 'finanzas' }, allowed: [] },
  responsable: { target: { role: 'responsable', companyId: MY_CO }, allowed: [] },
  personal: { target: { role: 'personal', companyId: MY_CO }, allowed: [] },
  hogar: { target: { role: 'hogar' }, allowed: [] },
};

describe('jerarquía de gestión de cuentas', () => {
  it('PR-23-002 · tabla de verdad completa: cada actor × acción × objetivo coincide con §6.2 [D-21, §6.2]', () => {
    let checked = 0;
    for (const [actorName, actor] of Object.entries(ACTORS)) {
      for (const action of ACCOUNT_ACTIONS) {
        for (const [targetName, target] of Object.entries(TARGETS)) {
          const expected = EXPECTED[actorName]![action].includes(targetName);
          expect(canManageAccount(actor, action, target), `${actorName} ${action} ${targetName}`).toBe(expected);
          checked++;
        }
      }
    }
    expect(checked).toBe(Object.keys(ACTORS).length * ACCOUNT_ACTIONS.length * Object.keys(TARGETS).length);
  });

  it('PR-23-003 · sobre sí mismo la jerarquía también se aplica: solo el superadmin edita sus credenciales por esta vía, y nadie se suspende ni se elimina [D-21, §6.2]', () => {
    // `create` no aplica: crear siempre es una cuenta nueva, nunca uno mismo.
    for (const [actorName, { target, allowed }] of Object.entries(SELF)) {
      for (const action of ACCOUNT_ACTIONS.filter((a) => a !== 'create')) {
        expect(canManageAccount(ACTORS[actorName]!, action, target), `${actorName} ${action} a sí mismo`).toBe(allowed.includes(action));
      }
    }
  });

  it('PR-23-004 · un actor suspendido no gestiona nada, aun siendo superadmin [§6.2, RS-06]', () => {
    for (const actor of Object.values(ACTORS)) {
      for (const action of ACCOUNT_ACTIONS) {
        for (const target of Object.values(TARGETS)) {
          expect(canManageAccount({ ...actor, accountStatus: 'suspended' }, action, target)).toBe(false);
        }
      }
    }
  });

  it('PR-23-005 · la política de contraseñas exige 8 a 72 caracteres con letras y números [RS-02]', () => {
    for (const ok of ['abcdefg1', 'Clave-2026', 'a1'.repeat(36)]) expect(passwordMeetsPolicy(ok), ok).toBe(true);
    for (const bad of ['abc1', 'abcdefgh', '12345678', '', 'a1'.repeat(36) + 'x']) expect(passwordMeetsPolicy(bad), bad).toBe(false);
  });
});
