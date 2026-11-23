import { randomUUID } from 'node:crypto';
import type { Transaccion, UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { canManageAccount, passwordMeetsPolicy, type AccountAction } from '../../domain/identity/account-policy.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { AdministradorAuth } from '../../domain/identity/ports.js';
import type { AccountHistory, AccountRecord, Accounts } from '../../domain/identity/repositories/accounts.js';
import type { Rol } from '../../domain/identity/roles.js';
import { Conflicto, ErrorValidacion, esErrorAplicacion, NoEncontrado, Prohibido } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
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
  auth: AdministradorAuth;
  accounts: Accounts;
  history: AccountHistory;
  unitOfWork: UnidadDeTrabajo;
  audit: RecordAudit;
  /** D-32: mientras no haya correo transaccional, las cuentas nacen con el correo confirmado. */
  confirmEmailOnCreate: boolean;
  newId?: () => string;
}

/** RS-01: el mismo mensaje si el correo ya existe o si algo más impide crear la cuenta. */
const accountNotCreated = () => new Conflicto('No se pudo crear la cuenta con esos datos', 'cuenta_no_creada');
const emailNotChanged = () => new Conflicto('No se pudo cambiar el correo', 'correo_no_cambiado');
const weakPassword = () => new ErrorValidacion('La contraseña debe tener al menos 8 caracteres, con letras y números', undefined, 'contrasena_debil');

function isEmailConflict(e: unknown): boolean {
  return esErrorAplicacion(e) && e.estadoHttp === 409 && (e.codigo === 'correo_en_uso' || e.codigo === 'duplicado');
}

export function createAccountService(deps: AccountServiceDeps): AccountService {
  const newId = deps.newId ?? randomUUID;

  /** Objetivo leído de la base y autorizado. Un objetivo de otra empresa para un responsable es 404 (RS-07). */
  async function authorizedTarget(actor: ActorContext, action: AccountAction, ref: AccountRef): Promise<AccountRecord> {
    const target = await deps.accounts.find(ref.role, ref.profileId);
    if (!target) throw new NoEncontrado('Cuenta no encontrada');
    if (actor.role === 'responsable' && target.companyId !== actor.companyId) throw new NoEncontrado('Cuenta no encontrada');
    const targetLevel = target.level ? { level: target.level } : {};
    const targetCompany = target.companyId ? { companyId: target.companyId } : {};
    if (!canManageAccount(actor, action, { role: target.role, ...targetLevel, ...targetCompany })) {
      throw new Prohibido('No puede gestionar esta cuenta', 'jerarquia');
    }
    return target;
  }

  function requireCredential(target: AccountRecord): string {
    if (!target.authId) throw new Conflicto('La cuenta ya no tiene credencial', 'cuenta_sin_credencial');
    return target.authId;
  }

  /** No se suspende ni elimina al último responsable activo de una empresa certificada (§6.2). */
  async function ensureNotLastManager(target: AccountRecord): Promise<void> {
    if (target.role !== 'responsable' || target.accountStatus !== 'active' || target.companyStatus !== 'certified' || !target.companyId) return;
    if (await deps.accounts.countOtherActiveManagers(target.companyId, target.profileId) === 0) {
      throw new Conflicto('Es el último responsable activo de la empresa', 'ultimo_responsable');
    }
  }

  /** Cambia correo y/o contraseña en Auth y sincroniza el correo del perfil; si la base falla, revierte el correo en Auth. */
  async function changeCredentials(target: AccountRecord, authId: string, changes: CredentialChanges, extra: (tx: Transaccion) => Promise<void>): Promise<void> {
    const email = changes.email?.trim().toLowerCase();
    try {
      await deps.auth.actualizar(authId, {
        ...(email !== undefined ? { correo: email } : {}),
        ...(changes.password !== undefined ? { contrasena: changes.password } : {}),
      });
    } catch (e) {
      throw isEmailConflict(e) ? emailNotChanged() : e;
    }
    try {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (email !== undefined && email !== target.email) await deps.accounts.updateEmail(target.role, target.profileId, email, tx);
        await extra(tx);
      });
    } catch (e) {
      if (email !== undefined && email !== target.email) await deps.auth.actualizar(authId, { correo: target.email });
      throw isEmailConflict(e) ? emailNotChanged() : e;
    }
  }

  function validateChanges(changes: CredentialChanges): void {
    if (changes.email === undefined && changes.password === undefined) {
      throw new ErrorValidacion('Indique el correo o la contraseña nuevos', undefined, 'sin_cambios');
    }
    if (changes.password !== undefined && !passwordMeetsPolicy(changes.password)) throw weakPassword();
  }

  return {
    async create(actor: ActorContext, input: CreateAccountInput) {
      if (!passwordMeetsPolicy(input.password)) throw weakPassword();
      const companyId = input.role === 'responsable' || input.role === 'personal' ? actor.companyId : undefined;
      const target = { role: input.role, ...(input.level ? { level: input.level } : {}), ...(companyId ? { companyId } : {}) };
      if (!canManageAccount(actor, 'create', target)) throw new Prohibido('No puede crear este tipo de cuenta', 'jerarquia');
      if (input.role === 'personal' && !input.zoneId) {
        throw new ErrorValidacion('Indique la zona de cobertura del personal', undefined, 'zona_requerida');
      }

      const profileId = newId();
      const email = input.email.trim().toLowerCase();
      let authId: string;
      try {
        ({ idAuth: authId } = await deps.auth.crear({
          correo: email, contrasena: input.password, correoConfirmado: deps.confirmEmailOnCreate,
          appMetadata: { rol: input.role, id_perfil: profileId },
        }));
      } catch (e) {
        throw isEmailConflict(e) ? accountNotCreated() : e;
      }

      try {
        await deps.unitOfWork.ejecutar(async (tx) => {
          await deps.accounts.insertProfile({
            role: input.role, profileId, authId, email, firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(),
            ...(input.level ? { level: input.level } : {}),
            ...(companyId ? { companyId } : {}),
            ...(input.zoneId ? { zoneId: input.zoneId } : {}),
          }, tx);
          await deps.accounts.recordConsent({
            authId, role: input.role, policyVersion: input.policyVersion,
            channel: actor.role === 'administrador' ? 'alta_por_administrador' : 'alta_por_empresa',
          }, tx);
          await deps.audit({ actor, action: 'crear_cuenta', entity: entityOf(input.role), entityId: profileId }, tx);
          if (input.withinTransaction) await input.withinTransaction(tx, profileId);
        });
      } catch (e) {
        // Compensación (§6.3): la credencial no puede quedar huérfana.
        await deps.auth.eliminar(authId);
        throw isEmailConflict(e) ? accountNotCreated() : e;
      }
      return { authId, profileId };
    },

    async updateOwnCredentials(actor: ActorContext, accessToken: string, changes: CredentialChanges) {
      validateChanges(changes);
      const own = await deps.accounts.find(actor.role, actor.profileId);
      if (!own || own.authId !== actor.authId) throw new NoEncontrado('Cuenta no encontrada');
      // RS-03: un cambio de contraseña cierra las demás sesiones. Se cierran antes de cambiarla porque Supabase, al
      // cambiar la contraseña desde el backend, cierra todas (también la actual): la app debe volver a iniciar sesión.
      if (changes.password !== undefined) await deps.auth.cerrarSesiones(accessToken, 'otras');
      await changeCredentials(own, actor.authId, changes, (tx) =>
        deps.audit({ actor, action: 'actualizar_credenciales_propias', entity: entityOf(actor.role), entityId: actor.profileId }, tx));
    },

    async editCredentials(actor: ActorContext, ref: AccountRef, changes: CredentialChanges) {
      validateChanges(changes);
      const target = await authorizedTarget(actor, 'edit_credentials', ref);
      const authId = requireCredential(target);
      await changeCredentials(target, authId, changes, (tx) =>
        deps.audit({ actor, action: 'editar_credenciales', entity: entityOf(target.role), entityId: target.profileId }, tx));
    },

    async suspend(actor: ActorContext, ref: AccountRef) {
      const target = await authorizedTarget(actor, 'suspend', ref);
      await ensureNotLastManager(target);
      const authId = target.authId;
      // El ban de Auth impide iniciar sesión y renovar tokens; las rutas sensibles lo consultan (RS-04).
      if (authId) await deps.auth.suspender(authId);
      try {
        await deps.unitOfWork.ejecutar(async (tx) => {
          if (target.role !== 'administrador') await deps.accounts.setAccountStatus(target.role, target.profileId, 'suspended', tx);
          await deps.audit({ actor, action: 'suspender_cuenta', entity: entityOf(target.role), entityId: target.profileId }, tx);
        });
      } catch (e) {
        if (authId) await deps.auth.reactivar(authId);
        throw e;
      }
    },

    async reactivate(actor: ActorContext, ref: AccountRef) {
      const target = await authorizedTarget(actor, 'reactivate', ref);
      const authId = target.authId;
      if (authId) await deps.auth.reactivar(authId);
      try {
        await deps.unitOfWork.ejecutar(async (tx) => {
          if (target.role !== 'administrador') await deps.accounts.setAccountStatus(target.role, target.profileId, 'active', tx);
          await deps.audit({ actor, action: 'reactivar_cuenta', entity: entityOf(target.role), entityId: target.profileId }, tx);
        });
      } catch (e) {
        if (authId) await deps.auth.suspender(authId);
        throw e;
      }
    },

    async remove(actor: ActorContext, ref: AccountRef) {
      const target = await authorizedTarget(actor, 'delete', ref);
      await ensureNotLastManager(target);
      const withHistory = await deps.history.hasHistory(target.role, target.profileId);
      const authId = target.authId;
      // Primero se bloquea el acceso; la credencial se borra al final (D-22: siempre).
      if (authId) await deps.auth.suspender(authId);
      try {
        await deps.unitOfWork.ejecutar(async (tx) => {
          if (withHistory) await deps.accounts.anonymize(target.role, target.profileId, tx);
          else await deps.accounts.delete(target.role, target.profileId, tx);
          await deps.audit({
            actor, action: withHistory ? 'anonimizar_cuenta' : 'eliminar_cuenta', entity: entityOf(target.role), entityId: target.profileId,
          }, tx);
        });
      } catch (e) {
        if (authId) await deps.auth.reactivar(authId);
        throw e;
      }
      if (authId) await deps.auth.eliminar(authId);
      return { outcome: withHistory ? 'anonymized' as const : 'deleted' as const };
    },

    async changeAdminLevel(actor, adminId, level) {
      if (actor.role !== 'administrador' || actor.level !== 'superadmin' || actor.accountStatus !== 'active') {
        throw new Prohibido('Solo un superadmin cambia niveles', 'jerarquia');
      }
      if ((level as string) === 'superadmin') throw new Prohibido('Nadie sube a superadmin por la API (§6.2)', 'jerarquia');
      await deps.unitOfWork.ejecutar(async (tx) => {
        const target = await deps.accounts.find('administrador', adminId, tx);
        if (!target) throw new NoEncontrado('Cuenta no encontrada');
        if (target.level === 'superadmin') {
          // Un superadmin no degrada a otro (como no lo suspende ni lo elimina); a sí mismo, solo si no es el último.
          if (target.profileId !== actor.profileId) throw new Prohibido('No puede cambiar el nivel de otro superadmin', 'jerarquia');
          if (await deps.accounts.countOtherSuperadmins(adminId, tx) === 0) {
            throw new Conflicto('Es el último superadmin', 'ultimo_superadmin');
          }
        }
        if (target.level === level) return;
        await deps.accounts.setAdminLevel(adminId, level, tx);
        await deps.audit({ actor, action: 'cambiar_nivel_administrador', entity: 'administrador', entityId: adminId, detail: { nivel: level } }, tx);
      });
    },

    async closeSessions(actor: ActorContext, accessToken: string, scope: 'global' | 'otras') {
      await deps.auth.cerrarSesiones(accessToken, scope);
      await deps.audit({ actor, action: scope === 'global' ? 'cerrar_todas_las_sesiones' : 'cerrar_otras_sesiones', entity: entityOf(actor.role), entityId: actor.profileId });
    },
  };
}

/** Nombre de la tabla de perfil, para la bitácora (`entidad_afectada`). */
function entityOf(role: Rol): string {
  return { hogar: 'usuario', responsable: 'responsable_empresa', personal: 'personal', administrador: 'administrador' }[role];
}
