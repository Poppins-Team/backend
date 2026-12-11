import { randomUUID } from 'node:crypto';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import { canManageAccount, passwordMeetsPolicy, type AccountAction } from '../../domain/identity/account-policy.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { AuthAdmin } from '../../domain/identity/ports.js';
import type { AccountHistory, AccountRecord, Accounts } from '../../domain/identity/repositories/accounts.js';
import type { Role } from '../../domain/identity/roles.js';
import { Conflict, ValidationError, isAppError, NotFound, Forbidden } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { BookingLifecycleService } from '../bookings/contract.js';
import type { AccountRef, AccountService, CreateAccountInput, CredentialChanges } from './contract.js';

/**
 * Servicio de cuentas (CP2.3, §6.2–6.3). Reimplementa el comportamiento de las funciones de referencia con las
 * mejoras obligatorias:
 * - Auth primero (con `app_metadata`), base después, y compensación si la base falla;
 * - jerarquía de §6.2 como política pura del dominio, evaluada contra el objetivo leído de la base;
 * - el correo vive en Auth y en el perfil: se escribe siempre en ese orden y se revierte Auth si la base falla;
 * - bitácora si el actor es administrador; log de auditoría si no (D-24);
 * - mensajes que no revelan si un correo existe (RS-01).
 */
export interface AccountServiceDeps {
  auth: AuthAdmin;
  accounts: Accounts;
  history: AccountHistory;
  unitOfWork: UnitOfWork;
  audit: RecordAudit;
  /** D-32: mientras no haya correo transaccional, las cuentas nacen con el correo confirmado. */
  confirmEmailOnCreate: boolean;
  /** CO-6: se llama con la cuenta tras cerrar sesiones (borra sus dispositivos push). */
  onSessionsClosed?: (authId: string) => Promise<void>;
  /** DEC-05: las reservas vivas del personal que se suspende o elimina. */
  staffAssignments?: Pick<BookingLifecycleService, 'activeOfStaff' | 'flagStaffBookings'>;
  newId?: () => string;
}

/** RS-01: el mismo mensaje si el correo ya existe o si algo más impide crear la cuenta. */
const accountNotCreated = () => new Conflict('No se pudo crear la cuenta con esos datos', 'account_not_created');
const emailNotChanged = () => new Conflict('No se pudo cambiar el correo', 'email_not_changed');
const weakPassword = () => new ValidationError('La contraseña debe tener al menos 8 caracteres, con letras y números', undefined, 'weak_password');

function isEmailConflict(e: unknown): boolean {
  return isAppError(e) && e.httpStatus === 409 && (e.code === 'email_in_use' || e.code === 'duplicate');
}

export function createAccountService(deps: AccountServiceDeps): AccountService {
  const newId = deps.newId ?? randomUUID;

  /** Objetivo leído de la base y autorizado. Un objetivo de otra empresa para un responsable es 404 (RS-07). */
  async function authorizedTarget(actor: ActorContext, action: AccountAction, ref: AccountRef): Promise<AccountRecord> {
    const target = await deps.accounts.find(ref.role, ref.profileId);
    if (!target) throw new NotFound('Cuenta no encontrada');
    if (actor.role === 'responsable' && target.companyId !== actor.companyId) throw new NotFound('Cuenta no encontrada');
    const targetLevel = target.level ? { level: target.level } : {};
    const targetCompany = target.companyId ? { companyId: target.companyId } : {};
    if (!canManageAccount(actor, action, { role: target.role, ...targetLevel, ...targetCompany })) {
      throw new Forbidden('No puede gestionar esta cuenta', 'hierarchy_violation');
    }
    return target;
  }

  function requireCredential(target: AccountRecord): string {
    if (!target.authId) throw new Conflict('La cuenta ya no tiene credencial', 'account_without_credential');
    return target.authId;
  }

  /** No se suspende ni elimina al último responsable activo de una empresa certificada (§6.2). */
  async function ensureNotLastManager(target: AccountRecord): Promise<void> {
    if (target.role !== 'responsable' || target.accountStatus !== 'active' || target.companyStatus !== 'certified' || !target.companyId) return;
    if (await deps.accounts.countOtherActiveManagers(target.companyId, target.profileId) === 0) {
      throw new Conflict('Es el último responsable activo de la empresa', 'last_manager');
    }
  }

  /**
   * DEC-05: un personal con reservas vivas no se suspende ni se elimina (409 con la lista). `force` solo vale para un
   * administrador; devuelve true si hay que marcar sus reservas confirmadas para revisión dentro de la transacción.
   */
  async function guardStaffAssignments(actor: ActorContext, target: AccountRecord, force: boolean | undefined): Promise<boolean> {
    if (target.role !== 'personal' || !deps.staffAssignments) return false;
    const active = await deps.staffAssignments.activeOfStaff(target.profileId);
    if (active.length === 0) return false;
    if (force === true && actor.role === 'administrador') return true;
    throw new Conflict('El personal tiene reservas asignadas: reasígnelas o cancélelas antes', 'staff_has_assignments', {
      reservas: active.map((b) => ({ codigo: b.code, estado: b.state, fecha: b.startsAt.toISOString() })),
    });
  }

  /** La parte de `force` dentro de la transacción: marca las confirmadas y deja el dato en el detalle de la bitácora. */
  async function flagForced(target: AccountRecord, tx: Transaction): Promise<Record<string, string>> {
    const flagged = await deps.staffAssignments!.flagStaffBookings(target.profileId, tx);
    return { forzar: 'true', reservasMarcadas: String(flagged.length) };
  }

  /** Cambia correo y/o contraseña en Auth y sincroniza el correo del perfil; si la base falla, revierte el correo en Auth. */
  async function changeCredentials(target: AccountRecord, authId: string, changes: CredentialChanges, extra: (tx: Transaction) => Promise<void>): Promise<void> {
    const email = changes.email?.trim().toLowerCase();
    try {
      await deps.auth.update(authId, {
        ...(email !== undefined ? { email: email } : {}),
        ...(changes.password !== undefined ? { password: changes.password } : {}),
      });
    } catch (e) {
      throw isEmailConflict(e) ? emailNotChanged() : e;
    }
    try {
      await deps.unitOfWork.run(async (tx) => {
        if (email !== undefined && email !== target.email) await deps.accounts.updateEmail(target.role, target.profileId, email, tx);
        await extra(tx);
      });
    } catch (e) {
      if (email !== undefined && email !== target.email) await deps.auth.update(authId, { email: target.email });
      throw isEmailConflict(e) ? emailNotChanged() : e;
    }
  }

  function validateChanges(changes: CredentialChanges): void {
    if (changes.email === undefined && changes.password === undefined) {
      throw new ValidationError('Indique el correo o la contraseña nuevos', undefined, 'no_changes');
    }
    if (changes.password !== undefined && !passwordMeetsPolicy(changes.password)) throw weakPassword();
  }

  return {
    async create(actor: ActorContext, input: CreateAccountInput) {
      // D-1: solo el administrador crea una cuenta sin contraseña; la persona la fija con el correo de recuperación.
      const withoutPassword = input.password === undefined;
      if (withoutPassword ? actor.role !== 'administrador' : !passwordMeetsPolicy(input.password!)) throw weakPassword();
      const byAdmin = actor.role === 'administrador' && input.role !== 'administrador';
      const companyId = input.role === 'responsable' || input.role === 'personal' ? (byAdmin ? input.companyId : actor.companyId) : undefined;
      const target = { role: input.role, ...(input.level ? { level: input.level } : {}), ...(companyId ? { companyId } : {}) };
      if (!canManageAccount(actor, 'create', target)) throw new Forbidden('No puede crear este tipo de cuenta', 'hierarchy_violation');
      if (input.role === 'personal' && !input.zoneId) {
        throw new ValidationError('Indique la zona de cobertura del personal', undefined, 'zone_required');
      }

      const profileId = newId();
      const email = input.email.trim().toLowerCase();
      let authId: string;
      try {
        ({ idAuth: authId } = await deps.auth.create({
          email: email, ...(input.password !== undefined ? { password: input.password } : {}),
          // Sin contraseña el correo nace confirmado: el enlace para fijarla ya prueba que es suyo.
          confirmedEmail: withoutPassword || deps.confirmEmailOnCreate,
          appMetadata: { rol: input.role, id_perfil: profileId },
        }));
      } catch (e) {
        throw isEmailConflict(e) ? accountNotCreated() : e;
      }

      try {
        await deps.unitOfWork.run(async (tx) => {
          if (input.beforeProfile) await input.beforeProfile(tx);
          await deps.accounts.insertProfile({
            role: input.role, profileId, authId, email, firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(),
            ...(input.level ? { level: input.level } : {}),
            ...(companyId ? { companyId } : {}),
            ...(input.zoneId ? { zoneId: input.zoneId } : {}),
            ...(input.phone ? { phone: input.phone.trim() } : {}),
            ...(byAdmin ? { createdByAdmin: actor.profileId } : {}),
          }, tx);
          await deps.accounts.recordConsent({
            authId, role: input.role, policyVersion: input.policyVersion,
            channel: actor.role === 'administrador' ? 'alta_por_administrador' : 'alta_por_empresa',
          }, tx);
          await deps.audit({
            actor, action: 'crear_cuenta', entity: entityOf(input.role), entityId: profileId,
            ...(input.reason !== undefined ? {
              reason: input.reason,
              newValue: JSON.stringify({
                nombres: input.firstNames.trim(), apellidos: input.lastNames.trim(), correo: email,
                ...(companyId ? { idEmpresa: companyId } : {}), ...(input.zoneId ? { idZona: input.zoneId } : {}),
              }),
            } : {}),
          }, tx);
          if (input.withinTransaction) await input.withinTransaction(tx, profileId);
        });
      } catch (e) {
        // Compensación (§6.3): la credencial no puede quedar huérfana.
        await deps.auth.delete(authId);
        throw isEmailConflict(e) ? accountNotCreated() : e;
      }
      if (!withoutPassword) return { authId, profileId };
      // La cuenta ya existe: si el correo no sale, la persona puede pedirlo con "olvidé mi contraseña" (mismo correo).
      try {
        await deps.auth.sendPasswordSetup(email);
        return { authId, profileId, passwordSetupSent: true };
      } catch {
        return { authId, profileId, passwordSetupSent: false };
      }
    },

    async updateOwnCredentials(actor: ActorContext, accessToken: string, changes: CredentialChanges) {
      validateChanges(changes);
      const own = await deps.accounts.find(actor.role, actor.profileId);
      if (!own || own.authId !== actor.authId) throw new NotFound('Cuenta no encontrada');
      // RS-03: un cambio de contraseña cierra las demás sesiones. Se cierran antes de cambiarla porque Supabase, al
      // cambiar la contraseña desde el backend, cierra todas (también la actual): la app debe volver a iniciar sesión.
      if (changes.password !== undefined) await deps.auth.closeSessions(accessToken, 'otras');
      await changeCredentials(own, actor.authId, changes, (tx) =>
        deps.audit({ actor, action: 'actualizar_credenciales_propias', entity: entityOf(actor.role), entityId: actor.profileId }, tx));
    },

    async editCredentials(actor: ActorContext, ref: AccountRef, changes: CredentialChanges, reason?: string) {
      validateChanges(changes);
      const target = await authorizedTarget(actor, 'edit_credentials', ref);
      const authId = requireCredential(target);
      const email = changes.email?.trim().toLowerCase();
      await changeCredentials(target, authId, changes, (tx) =>
        deps.audit({
          actor, action: 'editar_credenciales', entity: entityOf(target.role), entityId: target.profileId,
          // §3.4: el motivo y, si cambió, el correo anterior y el nuevo. La contraseña nunca va a la bitácora.
          ...(reason !== undefined ? { reason } : {}),
          ...(reason !== undefined && email !== undefined ? { previousValue: JSON.stringify({ correo: target.email }), newValue: JSON.stringify({ correo: email }) } : {}),
        }, tx));
    },

    async suspend(actor: ActorContext, ref: AccountRef, options?: { force?: boolean }) {
      const target = await authorizedTarget(actor, 'suspend', ref);
      await ensureNotLastManager(target);
      const forced = await guardStaffAssignments(actor, target, options?.force);
      const authId = target.authId;
      // El ban de Auth impide iniciar sesión y renovar tokens; las rutas sensibles lo consultan (RS-04).
      if (authId) await deps.auth.suspend(authId);
      try {
        await deps.unitOfWork.run(async (tx) => {
          if (target.role !== 'administrador') await deps.accounts.setAccountStatus(target.role, target.profileId, 'suspended', tx);
          const detail = forced ? await flagForced(target, tx) : undefined;
          await deps.audit({ actor, action: 'suspender_cuenta', entity: entityOf(target.role), entityId: target.profileId, ...(detail ? { detail } : {}) }, tx);
        });
      } catch (e) {
        if (authId) await deps.auth.reactivate(authId);
        throw e;
      }
    },

    async reactivate(actor: ActorContext, ref: AccountRef) {
      const target = await authorizedTarget(actor, 'reactivate', ref);
      const authId = target.authId;
      if (authId) await deps.auth.reactivate(authId);
      try {
        await deps.unitOfWork.run(async (tx) => {
          if (target.role !== 'administrador') await deps.accounts.setAccountStatus(target.role, target.profileId, 'active', tx);
          await deps.audit({ actor, action: 'reactivar_cuenta', entity: entityOf(target.role), entityId: target.profileId }, tx);
        });
      } catch (e) {
        if (authId) await deps.auth.suspend(authId);
        throw e;
      }
    },

    async remove(actor: ActorContext, ref: AccountRef, options?: { force?: boolean }) {
      const target = await authorizedTarget(actor, 'delete', ref);
      await ensureNotLastManager(target);
      const forced = await guardStaffAssignments(actor, target, options?.force);
      const withHistory = await deps.history.hasHistory(target.role, target.profileId);
      const authId = target.authId;
      // Primero se bloquea el acceso; la credencial se borra al final (D-22: siempre).
      if (authId) await deps.auth.suspend(authId);
      try {
        await deps.unitOfWork.run(async (tx) => {
          const detail = forced ? await flagForced(target, tx) : undefined;
          if (withHistory) await deps.accounts.anonymize(target.role, target.profileId, tx);
          else await deps.accounts.delete(target.role, target.profileId, tx);
          await deps.audit({
            actor, action: withHistory ? 'anonimizar_cuenta' : 'eliminar_cuenta', entity: entityOf(target.role), entityId: target.profileId,
            ...(detail ? { detail } : {}),
          }, tx);
        });
      } catch (e) {
        if (authId) await deps.auth.reactivate(authId);
        throw e;
      }
      if (authId) await deps.auth.delete(authId);
      return { outcome: withHistory ? 'anonymized' as const : 'deleted' as const };
    },

    async changeAdminLevel(actor, adminId, level) {
      if (actor.role !== 'administrador' || actor.level !== 'superadmin' || actor.accountStatus !== 'active') {
        throw new Forbidden('Solo un superadmin cambia niveles', 'hierarchy_violation');
      }
      if ((level as string) === 'superadmin') throw new Forbidden('Nadie sube a superadmin por la API (§6.2)', 'hierarchy_violation');
      await deps.unitOfWork.run(async (tx) => {
        const target = await deps.accounts.find('administrador', adminId, tx);
        if (!target) throw new NotFound('Cuenta no encontrada');
        if (target.level === 'superadmin') {
          // Un superadmin no degrada a otro (como no lo suspende ni lo elimina); a sí mismo, solo si no es el último.
          if (target.profileId !== actor.profileId) throw new Forbidden('No puede cambiar el nivel de otro superadmin', 'hierarchy_violation');
          if (await deps.accounts.countOtherSuperadmins(adminId, tx) === 0) {
            throw new Conflict('Es el último superadmin', 'last_superadmin');
          }
        }
        if (target.level === level) return;
        await deps.accounts.setAdminLevel(adminId, level, tx);
        await deps.audit({ actor, action: 'cambiar_nivel_administrador', entity: 'administrador', entityId: adminId, detail: { nivel: level } }, tx);
      });
    },

    async closeSessions(actor: ActorContext, accessToken: string, scope: 'global' | 'otras') {
      await deps.auth.closeSessions(accessToken, scope);
      // CO-6: los dispositivos push de la cuenta se borran; la app vuelve a registrar el suyo (POST /dispositivos).
      await deps.onSessionsClosed?.(actor.authId);
      await deps.audit({ actor, action: scope === 'global' ? 'cerrar_todas_las_sesiones' : 'cerrar_otras_sesiones', entity: entityOf(actor.role), entityId: actor.profileId });
    },
  };
}

/** Nombre de la tabla de perfil, para la bitácora (`entidad_afectada`). */
function entityOf(role: Role): string {
  return { hogar: 'usuario', responsable: 'responsable_empresa', personal: 'personal', administrador: 'administrador' }[role];
}
