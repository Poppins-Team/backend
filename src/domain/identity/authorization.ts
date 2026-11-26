import type { ActorContext } from './actor.js';
import type { NivelAdmin, Rol } from './roles.js';

/**
 * Política de acceso (CP2.2): qué actor puede usar una ruta según su rol, su nivel, su `aal` y el estado de su
 * cuenta y su empresa. Es pura: no lee la base ni conoce HTTP. Todo lo que no se permite explícitamente se niega
 * (RS-06).
 */

/** `anonymous`: ruta pública sin token. `unregistered`: credencial válida todavía sin rol (D-33). */
export type RouteRole = Rol | 'anonymous' | 'unregistered';
export type AccessMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';
/**
 * `pending-company-read`: el responsable de una empresa pendiente puede usar esta ruta (D-30).
 * `unverified-staff`: el personal todavía no verificado (pendiente o rechazado) puede usar esta ruta (D-31).
 */
export type RouteGate = 'standard' | 'pending-company-read' | 'unverified-staff';

export interface AccessRequirement {
  method: AccessMethod;
  roles: readonly RouteRole[];
  /** Solo para administradores: niveles admitidos. Sin `levels`, cualquier nivel. */
  levels?: readonly NivelAdmin[];
  aal2: boolean;
  gate: RouteGate;
}

export type AccessDenialCode =
  | 'prohibido'
  | 'aal2_requerido'
  | 'cuenta_inactiva'
  | 'personal_no_verificado'
  | 'empresa_no_certificada'
  | 'empresa_suspendida';

export type AccessDecision =
  | { kind: 'allow' }
  /** D-30: responsable invitado de una empresa ya certificada; se activa en su primer acceso y pasa. */
  | { kind: 'activate-manager' }
  | { kind: 'deny'; code: AccessDenialCode };

/** Textos para el cliente: genéricos, sin datos internos. */
export const ACCESS_DENIAL_MESSAGES: Readonly<Record<AccessDenialCode, string>> = {
  prohibido: 'No tiene permiso para esta operación',
  aal2_requerido: 'Esta operación requiere el segundo factor de autenticación',
  cuenta_inactiva: 'No tiene acceso con esta cuenta',
  personal_no_verificado: 'Su cuenta todavía no está verificada',
  empresa_no_certificada: 'La empresa todavía no está certificada',
  empresa_suspendida: 'La empresa está suspendida: solo puede consultar',
};

const ALLOW: AccessDecision = { kind: 'allow' };
const deny = (code: AccessDenialCode): AccessDecision => ({ kind: 'deny', code });

export function evaluateAccess(actor: ActorContext, requirement: AccessRequirement): AccessDecision {
  if (!requirement.roles.includes(actor.role)) return deny('prohibido');
  if (actor.accountStatus === 'suspended') return deny('cuenta_inactiva');

  if (actor.role === 'administrador') {
    if (requirement.levels && (!actor.level || !requirement.levels.includes(actor.level))) return deny('prohibido');
  }
  // RS-05 / D-34: la ruta decide si exige aal2 (todo /admin/* lo exige).
  if (requirement.aal2 && actor.aal !== 'aal2') return deny('aal2_requerido');

  switch (actor.role) {
    case 'administrador':
    case 'hogar':
      return ALLOW;
    case 'personal':
      // D-31: sin verificar solo entra a las rutas marcadas (reenviar sus documentos).
      if (actor.verificationStatus === 'verified' || requirement.gate === 'unverified-staff') return ALLOW;
      return deny('personal_no_verificado');
    case 'responsable':
      // D-30: una empresa suspendida solo conserva la lectura.
      if (actor.companyStatus === 'suspended') return requirement.method === 'get' ? ALLOW : deny('empresa_suspendida');
      // D-30: con la empresa pendiente solo entra a las rutas marcadas para ello (/yo, su empresa, su verificación).
      if (actor.companyStatus !== 'certified') {
        return requirement.gate === 'pending-company-read' ? ALLOW : deny('empresa_no_certificada');
      }
      return actor.accountStatus === 'invited' ? { kind: 'activate-manager' } : ALLOW;
  }
}

/**
 * Capacidades de administrador por nivel (§6.4). Las rutas de administración declaran sus niveles con
 * `levelsFor(capacidad)` en vez de repetir la lista.
 */
export const ADMIN_CAPABILITIES = {
  manage_admins: ['superadmin'],
  certify_companies: ['superadmin', 'operaciones'],
  view_verification_documents: ['superadmin', 'operaciones'],
  manage_accounts: ['superadmin', 'operaciones'],
  view_accounts: ['superadmin', 'operaciones', 'soporte'],
  support_operations: ['superadmin', 'operaciones', 'soporte'],
  view_payments: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
  finance_operations: ['superadmin', 'finanzas'],
  manage_catalog: ['superadmin', 'operaciones'],
  view_reports: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
  view_audit_log: ['superadmin'],
} as const satisfies Record<string, readonly NivelAdmin[]>;

export type AdminCapability = keyof typeof ADMIN_CAPABILITIES;

export function levelsFor(capability: AdminCapability): readonly NivelAdmin[] {
  return ADMIN_CAPABILITIES[capability];
}
