import type { ActorContext } from './actor.js';
import type { AdminLevel, Role } from './roles.js';

/**
 * Política de acceso (CP2.2): qué actor puede usar una ruta según su rol, su nivel, su `aal` y el estado de su
 * cuenta y su empresa. Es pura: no lee la base ni conoce HTTP. Todo lo que no se permite explícitamente se niega
 * (RS-06).
 */

/** `anonymous`: ruta pública sin token. `unregistered`: credencial válida todavía sin rol (D-33). */
export type RouteRole = Role | 'anonymous' | 'unregistered';
export type AccessMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';
/**
 * `pending-company-read`: el responsable de una empresa pendiente puede usar esta ruta (D-30).
 * `unverified-staff`: el personal todavía no verificado (pendiente o rechazado) puede usar esta ruta (D-31).
 * `suspended-bookings`: una empresa suspendida con la política `mantener` sigue asignando, reasignando y cancelando las
 * reservas creadas antes de su suspensión (DEC-04); el caso de uso comprueba la reserva, la puerta solo deja pasar.
 */
export type RouteGate = 'standard' | 'pending-company-read' | 'unverified-staff' | 'suspended-bookings';

export interface AccessRequirement {
  method: AccessMethod;
  roles: readonly RouteRole[];
  /** Solo para administradores: niveles admitidos. Sin `levels`, cualquier nivel. */
  levels?: readonly AdminLevel[];
  aal2: boolean;
  gate: RouteGate;
  /** La ruta sigue abierta aunque haya una política nueva sin aceptar (`POST /yo/consentimiento`). */
  skipConsent?: boolean;
}

export type AccessDenialCode =
  | 'forbidden'
  | 'aal2_required'
  | 'account_inactive'
  | 'staff_not_verified'
  | 'company_not_certified'
  | 'company_suspended';

export type AccessDecision =
  | { kind: 'allow' }
  /** D-30: responsable invitado de una empresa ya certificada; se activa en su primer acceso y pasa. */
  | { kind: 'activate-manager' }
  | { kind: 'deny'; code: AccessDenialCode };

/** Textos para el cliente: genéricos, sin datos internos. */
export const ACCESS_DENIAL_MESSAGES: Readonly<Record<AccessDenialCode, string>> = {
  forbidden: 'No tiene permiso para esta operación',
  aal2_required: 'Esta operación requiere el segundo factor de autenticación',
  account_inactive: 'No tiene acceso con esta cuenta',
  staff_not_verified: 'Su cuenta todavía no está verificada',
  company_not_certified: 'La empresa todavía no está certificada',
  company_suspended: 'La empresa está suspendida: solo puede consultar',
};

const ALLOW: AccessDecision = { kind: 'allow' };
const deny = (code: AccessDenialCode): AccessDecision => ({ kind: 'deny', code });

export function evaluateAccess(actor: ActorContext, requirement: AccessRequirement): AccessDecision {
  if (!requirement.roles.includes(actor.role)) return deny('forbidden');
  if (actor.accountStatus === 'suspended') return deny('account_inactive');

  if (actor.role === 'administrador') {
    if (requirement.levels && (!actor.level || !requirement.levels.includes(actor.level))) return deny('forbidden');
  }
  // RS-05 / D-34: la ruta decide si exige aal2 (todo /admin/* lo exige).
  if (requirement.aal2 && actor.aal !== 'aal2') return deny('aal2_required');

  switch (actor.role) {
    case 'administrador':
    case 'hogar':
      return ALLOW;
    case 'personal':
      // D-31 y DEC-10: sin verificar solo entra a las rutas de su propia cuenta (`GET /yo` trae el motivo del rechazo).
      if (actor.verificationStatus === 'verified' || requirement.gate === 'unverified-staff' || requirement.gate === 'pending-company-read') return ALLOW;
      return deny('staff_not_verified');
    case 'responsable':
      // D-30: una empresa suspendida solo conserva la lectura.
      if (actor.companyStatus === 'suspended') {
        return requirement.method === 'get' || requirement.gate === 'suspended-bookings' ? ALLOW : deny('company_suspended');
      }
      // D-30: con la empresa pendiente solo entra a las rutas marcadas para ello (/yo, su empresa, su verificación).
      if (actor.companyStatus !== 'certified') {
        return requirement.gate === 'pending-company-read' ? ALLOW : deny('company_not_certified');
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
  /** B3: ver el listado y el detalle de las empresas (antes solo certificaban operaciones y superadmin). */
  view_companies: ['superadmin', 'operaciones', 'soporte', 'finanzas'],
  /** B3: cancelar una reserva con reembolso total; soporte y finanzas la consultan pero no la cancelan. */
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
  // ORDEN-CC-BACKEND-3 (Anexo B, DEC-09 y DEC-13): gestión total desde el portal, siempre con motivo y bitácora.
  /** G3: alta y edición de hogares, sus direcciones, teléfonos y métodos de pago. */
  manage_households: ['superadmin', 'operaciones'],
  /** G4: alta asistida y edición de empresas, zonas, servicios, cupos y responsables. */
  manage_companies: ['superadmin', 'operaciones'],
  /** G5: alta y edición del personal de una empresa. */
  manage_staff: ['superadmin', 'operaciones'],
  /** G2 (DEC-08): el catálogo global de sectores; empresas y hogares solo escogen de la lista. */
  manage_sectors: ['superadmin', 'operaciones'],
  /** G7: avisos manuales a un usuario, a una empresa o a un rol. */
  send_notifications: ['superadmin', 'operaciones', 'soporte'],
  /** G8: cargos y abonos a una empresa fuera de una reserva. */
  finance_adjustments: ['superadmin', 'finanzas'],
} as const satisfies Record<string, readonly AdminLevel[]>;

export type AdminCapability = keyof typeof ADMIN_CAPABILITIES;

export function levelsFor(capability: AdminCapability): readonly AdminLevel[] {
  return ADMIN_CAPABILITIES[capability];
}

/** Las capacidades de un nivel, para que el portal muestre u oculte acciones sin repetir la tabla (`GET /yo`). */
export function capabilitiesOf(level: AdminLevel): AdminCapability[] {
  return (Object.keys(ADMIN_CAPABILITIES) as AdminCapability[]).filter((c) => (ADMIN_CAPABILITIES[c] as readonly AdminLevel[]).includes(level));
}
