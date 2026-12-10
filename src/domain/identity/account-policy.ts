import type { ActorContext } from './actor.js';
import type { AdminLevel, Role } from './roles.js';

/**
 * Jerarquía de gestión de cuentas (§6.2, D-21) como política pura: `canManageAccount(actor, acción, objetivo)`.
 *
 * | Actor                       | Crear                                   | Editar credenciales                 | Suspender / reactivar / eliminar           |
 * |-----------------------------|-----------------------------------------|-------------------------------------|--------------------------------------------|
 * | superadmin                  | administradores no superadmin; hogares, responsables y personal (BACKEND-3) | cualquier cuenta (incluido superadmin) | administradores no superadmin y no administrativas |
 * | operaciones                 | hogares, responsables y personal (BACKEND-3) | responsables, personal y hogares    | responsables, personal y hogares           |
 * | soporte, finanzas           | —                                       | —                                   | —                                          |
 * | responsable (activo, empresa certificada) | personal y responsables de su empresa | personal de su empresa      | personal de su empresa                     |
 * | personal, hogar             | —                                       | —                                   | —                                          |
 *
 * La jerarquía se aplica también cuando el objetivo es el propio actor: por esta vía solo un superadmin se edita a
 * sí mismo (los cambios propios van por `updateOwnCredentials`). El objetivo se evalúa con su rol y nivel ACTUALES,
 * leídos de la base.
 */
export type AccountAction = 'create' | 'edit_credentials' | 'suspend' | 'reactivate' | 'delete';
export const ACCOUNT_ACTIONS: readonly AccountAction[] = ['create', 'edit_credentials', 'suspend', 'reactivate', 'delete'];

export interface AccountTarget {
  role: Role;
  /** Obligatorio si el objetivo es administrador. */
  level?: AdminLevel;
  /** Empresa del objetivo (responsable o personal). */
  companyId?: string;
}

export function canManageAccount(actor: ActorContext, action: AccountAction, target: AccountTarget): boolean {
  if (actor.accountStatus !== 'active') return false;
  if (target.role === 'administrador' && !target.level) return false;

  if (actor.role === 'administrador') {
    // BACKEND-3 D-1 (G3 a G5): superadmin y operaciones dan de alta hogares, responsables y personal a nombre de otro.
    if (action === 'create' && target.role !== 'administrador') return actor.level === 'superadmin' || actor.level === 'operaciones';
    if (actor.level === 'superadmin') {
      if (action === 'create') return target.role === 'administrador' && target.level !== 'superadmin';
      if (action === 'edit_credentials') return true;
      return !(target.role === 'administrador' && target.level === 'superadmin');
    }
    if (actor.level === 'operaciones') return action !== 'create' && target.role !== 'administrador';
    return false;
  }

  if (actor.role === 'responsable') {
    if (actor.companyStatus !== 'certified' || !actor.companyId || target.companyId !== actor.companyId) return false;
    if (action === 'create') return target.role === 'personal' || target.role === 'responsable';
    return target.role === 'personal';
  }

  return false;
}

/** RS-02: al menos 8 caracteres, con letras y números. Máximo 72 (límite de Supabase Auth). */
export function passwordMeetsPolicy(password: string): boolean {
  return password.length >= 8 && password.length <= 72 && /[A-Za-z]/.test(password) && /\d/.test(password);
}
