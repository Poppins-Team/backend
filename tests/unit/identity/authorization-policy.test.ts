import { describe, expect, it } from 'vitest';
import { createAuthorize } from '../../../src/application/identity/authorize.js';
import type { ActorContext, CompanyStatus, StaffVerificationStatus } from '../../../src/domain/identity/actor.js';
import {
  ACCESS_DENIAL_MESSAGES, ADMIN_CAPABILITIES, capabilitiesOf, evaluateAccess, levelsFor, type AccessMethod, type AccessRequirement, type AdminCapability,
} from '../../../src/domain/identity/authorization.js';
import { ADMIN_LEVELS, ROLES, type AdminLevel, type Role } from '../../../src/domain/identity/roles.js';

/** Política de acceso de CP2.2 en tabla: rol, nivel, aal2 y puertas de estado. */
const ID = '00000000-0000-4000-8000-000000000001';
const COMPANY = '00000000-0000-4000-8000-000000000002';

function actor(role: Role, extra: Partial<ActorContext> = {}): ActorContext {
  const base: ActorContext = { authId: ID, role, profileId: ID, aal: 'aal1', accountStatus: 'active' };
  if (role === 'responsable') Object.assign(base, { companyId: COMPANY, companyStatus: 'certified' });
  if (role === 'personal') Object.assign(base, { companyId: COMPANY, companyStatus: 'certified', verificationStatus: 'verified' });
  if (role === 'administrador') Object.assign(base, { level: 'superadmin', aal: 'aal2' });
  return { ...base, ...extra };
}

function req(roles: AccessRequirement['roles'], extra: Partial<AccessRequirement> = {}): AccessRequirement {
  return { method: 'get', roles, aal2: false, gate: 'standard', ...extra };
}

const decision = (a: ActorContext, r: AccessRequirement) => {
  const d = evaluateAccess(a, r);
  return d.kind === 'deny' ? d.code : d.kind;
};

describe('política de acceso', () => {
  it('PR-22-001 · cada rol pasa solo por las rutas que lo declaran; un rol no declarado se niega (todas las combinaciones) [S2, RS-06]', () => {
    for (const role of ROLES) {
      for (const declared of ROLES) {
        expect(decision(actor(role), req([declared])), `${role} en ruta de ${declared}`).toBe(role === declared ? 'allow' : 'forbidden');
      }
      expect(decision(actor(role), req(['unregistered']))).toBe('forbidden');
      expect(decision(actor(role), req(['anonymous']))).toBe('forbidden');
    }
  });

  it('PR-22-002 · la matriz de capacidades por nivel es la de §6.4 y cada nivel solo pasa por las suyas [S2, §6.4]', () => {
    const expected: Record<AdminCapability, readonly AdminLevel[]> = {
      manage_admins: ['superadmin'],
      certify_companies: ['superadmin', 'operaciones'],
      view_verification_documents: ['superadmin', 'operaciones'],
      manage_accounts: ['superadmin', 'operaciones'],
      view_companies: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
      manage_bookings: ['superadmin', 'operaciones'],
      view_accounts: ['superadmin', 'operaciones', 'soporte'],
      support_operations: ['superadmin', 'operaciones', 'soporte'],
      view_payments: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
      finance_operations: ['superadmin', 'finanzas'],
      manage_catalog: ['superadmin', 'operaciones'],
      view_reports: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
      view_audit_log: ['superadmin'],
      view_bookings: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
      view_settings: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
      edit_settings: ['superadmin'],
      manage_households: ['superadmin', 'operaciones'],
      manage_companies: ['superadmin', 'operaciones'],
      manage_staff: ['superadmin', 'operaciones'],
      manage_sectors: ['superadmin', 'operaciones'],
      send_notifications: ['superadmin', 'operaciones', 'soporte'],
      finance_adjustments: ['superadmin', 'finanzas'],
    };
    expect(ADMIN_CAPABILITIES).toEqual(expected);
    for (const capability of Object.keys(expected) as AdminCapability[]) {
      for (const level of ADMIN_LEVELS) {
        const allowed = levelsFor(capability).includes(level);
        expect(decision(actor('administrador', { level }), req(['administrador'], { levels: levelsFor(capability), aal2: true })), `${level} → ${capability}`)
          .toBe(allowed ? 'allow' : 'forbidden');
      }
    }
    // Sin `levels`, cualquier nivel.
    for (const level of ADMIN_LEVELS) expect(decision(actor('administrador', { level }), req(['administrador']))).toBe('allow');
  });

  it('PR-133-007 · PB-09 · capabilitiesOf devuelve exactamente las capacidades de cada nivel (lo que el portal lee en GET /yo) [B3]', () => {
    for (const level of ADMIN_LEVELS) {
      const own = capabilitiesOf(level);
      for (const capability of Object.keys(ADMIN_CAPABILITIES) as AdminCapability[]) {
        expect(own.includes(capability), `${level} → ${capability}`).toBe(levelsFor(capability).includes(level));
      }
    }
    expect(capabilitiesOf('soporte')).toContain('view_companies');
    expect(capabilitiesOf('soporte')).not.toContain('manage_bookings');
    expect(capabilitiesOf('finanzas')).not.toContain('support_operations');
  });

  it('PR-22-003 · una ruta aal2 niega aal1 a cualquier rol, también al superadmin [S4, RS-05, D-34]', () => {
    for (const role of ROLES) {
      expect(decision(actor(role, { aal: 'aal1' }), req([role], { aal2: true }))).toBe('aal2_required');
      expect(decision(actor(role, { aal: 'aal2' }), req([role], { aal2: true }))).toBe('allow');
    }
    // El nivel se evalúa antes que el aal: a un nivel no permitido no se le sugiere elevar la sesión.
    expect(decision(actor('administrador', { level: 'soporte', aal: 'aal1' }), req(['administrador'], { levels: ['superadmin'], aal2: true }))).toBe('forbidden');
  });

  it('PR-22-004 · el personal opera solo verificado; pendiente o rechazado se niega [CP2.2, RN-04]', () => {
    const cases: [StaffVerificationStatus | undefined, string][] = [['verified', 'allow'], ['pending', 'staff_not_verified'], ['rejected', 'staff_not_verified'], [undefined, 'staff_not_verified']];
    for (const [status, expected] of cases) {
      const a = actor('personal');
      if (status) a.verificationStatus = status; else delete a.verificationStatus;
      expect(decision(a, req(['personal']))).toBe(expected);
    }
  });

  it('PR-51-011 · la puerta unverified-staff deja pasar al personal pendiente o rechazado (D-31); no abre nada a otro rol ni a una cuenta suspendida [D-31, CP5.1]', () => {
    const gate = req(['personal'], { gate: 'unverified-staff' });
    for (const status of ['verified', 'pending', 'rejected'] as const) {
      expect(decision(actor('personal', { verificationStatus: status }), gate)).toBe('allow');
    }
    expect(decision(actor('personal', { verificationStatus: 'pending', accountStatus: 'suspended' }), gate)).toBe('account_inactive');
    expect(decision(actor('hogar'), gate)).toBe('forbidden');
    // Aun en una ruta que también declarara al responsable, esta puerta no abre la empresa pendiente (eso es D-30).
    expect(decision(actor('responsable', { companyStatus: 'pending' }), req(['personal', 'responsable'], { gate: 'unverified-staff' }))).toBe('company_not_certified');
  });

  it('PR-22-005 · puertas del responsable (D-30): empresa × cuenta × puerta × método [CP2.2, D-30]', () => {
    const table: [CompanyStatus, 'active' | 'invited', 'standard' | 'pending-company-read', AccessMethod, string][] = [
      ['certified', 'active', 'standard', 'post', 'allow'],
      ['certified', 'invited', 'standard', 'get', 'activate-manager'],
      ['certified', 'invited', 'pending-company-read', 'get', 'activate-manager'],
      ['pending', 'invited', 'standard', 'get', 'company_not_certified'],
      ['pending', 'invited', 'pending-company-read', 'get', 'allow'],
      ['pending', 'invited', 'pending-company-read', 'post', 'allow'],
      ['pending', 'active', 'standard', 'get', 'company_not_certified'],
      ['suspended', 'active', 'standard', 'get', 'allow'],
      ['suspended', 'active', 'standard', 'post', 'company_suspended'],
      ['suspended', 'active', 'standard', 'patch', 'company_suspended'],
      ['suspended', 'active', 'standard', 'delete', 'company_suspended'],
      ['suspended', 'invited', 'standard', 'get', 'allow'],
    ];
    for (const [companyStatus, accountStatus, gate, method, expected] of table) {
      expect(decision(actor('responsable', { companyStatus, accountStatus }), req(['responsable'], { gate, method })),
        `${companyStatus}/${accountStatus}/${gate}/${method}`).toBe(expected);
    }
  });

  it('PR-22-006 · una cuenta suspendida se niega en cualquier ruta, aun declarada [CP2.2, S18]', () => {
    for (const role of ROLES) expect(decision(actor(role, { accountStatus: 'suspended' }), req([role]))).toBe('account_inactive');
  });

  it('PR-22-007 · authorize: una negación es 403 con su código y mensaje genérico; el invitado de empresa certificada se activa una vez [CP2.2, D-30]', async () => {
    const activated: string[] = [];
    const authorize = createAuthorize({ managerActivation: { activateInvited: async (id) => { activated.push(id); return true; } } });

    await expect(authorize(actor('hogar'), req(['personal']))).rejects.toMatchObject({ httpStatus: 403, code: 'forbidden', message: ACCESS_DENIAL_MESSAGES.forbidden });
    await expect(authorize(actor('administrador', { aal: 'aal1' }), req(['administrador'], { aal2: true })))
      .rejects.toMatchObject({ httpStatus: 403, code: 'aal2_required' });

    const invited = actor('responsable', { accountStatus: 'invited' });
    expect(await authorize(invited, req(['responsable']))).toEqual({ ...invited, accountStatus: 'active' });
    expect(activated).toEqual([ID]);

    const active = actor('responsable');
    expect(await authorize(active, req(['responsable']))).toBe(active);
    expect(activated).toEqual([ID]);
  });
});
