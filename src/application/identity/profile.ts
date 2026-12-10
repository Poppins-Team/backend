import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { Accounts } from '../../domain/identity/repositories/accounts.js';
import type { OwnProfiles } from '../../domain/identity/repositories/own-profiles.js';
import type { OnBehalf } from '../../domain/administration/on-behalf.js';
import type { OwnProfileChanges, OwnProfileView } from '../../domain/identity/repositories/own-profiles.js';
import { ValidationError, NotFound, Forbidden } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { OpenTicket } from '../support/contract.js';
import type { ProfileService } from './contract.js';

/** Perfil propio, consentimiento y solicitud de supresión (CP2.4). */
export function createProfileService(deps: {
  profiles: OwnProfiles;
  accounts: Pick<Accounts, 'recordConsent' | 'latestConsentVersion'>;
  /** Versión vigente de la política (B5.11). */
  policyVersion?: string;
  unitOfWork: UnitOfWork;
  openTicket: OpenTicket;
  audit: RecordAudit;
}): ProfileService {
  async function getOwn(actor: Parameters<ProfileService['getOwn']>[0]) {
    const view = await deps.profiles.get(actor.role, actor.profileId);
    if (!view) throw new NotFound('Cuenta no encontrada');
    if (deps.policyVersion && actor.role !== 'administrador') {
      const accepted = await deps.accounts.latestConsentVersion(actor.authId);
      return { ...view, policy: { current: deps.policyVersion, ...(accepted ? { accepted } : {}) } };
    }
    return view;
  }

  const noChanges = (changes: OwnProfileChanges) =>
    changes.firstNames === undefined && changes.lastNames === undefined && changes.phone === undefined;

  /** Nombres, apellidos y teléfono tal como los guarda la bitácora (solo los campos que cambian). */
  function profileValue(view: OwnProfileView, changes: OwnProfileChanges): string {
    return JSON.stringify({
      ...(changes.firstNames !== undefined ? { nombres: view.firstNames } : {}),
      ...(changes.lastNames !== undefined ? { apellidos: view.lastNames } : {}),
      ...(changes.phone !== undefined ? { telefono: view.phone } : {}),
    });
  }

  return {
    getOwn,

    async updateOnBehalf(actor, role, onBehalf: OnBehalf, changes) {
      if (actor.role !== 'administrador') throw new Forbidden('Solo un administrador actúa a nombre de otro', 'forbidden');
      if (noChanges(changes)) throw new ValidationError('No hay cambios', undefined, 'no_changes');
      const before = await deps.profiles.get(role, onBehalf.profileId);
      if (!before) throw new NotFound('Cuenta no encontrada', 'account_not_found');
      await deps.unitOfWork.run(async (tx) => {
        await deps.profiles.update(role, onBehalf.profileId, changes, tx);
        const after: OwnProfileView = {
          ...before,
          ...(changes.firstNames !== undefined ? { firstNames: changes.firstNames } : {}),
          ...(changes.lastNames !== undefined ? { lastNames: changes.lastNames } : {}),
          ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
        };
        await deps.audit({
          actor, action: 'editar_perfil', entity: PROFILE_TABLE[role], entityId: onBehalf.profileId, reason: onBehalf.reason,
          previousValue: profileValue(before, changes), newValue: profileValue(after, changes),
        }, tx);
      });
      return (await deps.profiles.get(role, onBehalf.profileId))!;
    },

    async updateOwn(actor, changes) {
      if (noChanges(changes)) {
        throw new ValidationError('No hay cambios', undefined, 'no_changes');
      }
      if (actor.role === 'administrador' && changes.phone !== undefined) {
        throw new ValidationError('El administrador no tiene teléfono en su perfil', undefined, 'field_not_editable');
      }
      await deps.unitOfWork.run(async (tx) => {
        await deps.profiles.update(actor.role, actor.profileId, changes, tx);
        await deps.audit({ actor, action: 'actualizar_perfil_propio', entity: 'perfil', entityId: actor.profileId }, tx);
      });
      return getOwn(actor);
    },

    async acceptPolicy(actor, policyVersion, meta) {
      await deps.unitOfWork.run((tx) =>
        deps.accounts.recordConsent({ authId: actor.authId, role: actor.role, policyVersion, channel: 'app', ip: meta.ip }, tx));
    },

    async requestErasure(actor, reason) {
      if (actor.role !== 'hogar') throw new Forbidden('Solo un hogar solicita la supresión por esta vía', 'forbidden');
      const message = ['Solicitud de supresión de datos del titular (D-39).', reason?.trim()].filter(Boolean).join('\n\nMotivo: ');
      return deps.unitOfWork.run(async (tx) => {
        const { code } = await deps.openTicket({ householdId: actor.profileId, type: 'otro', firstMessage: message }, tx);
        await deps.audit({ actor, action: 'solicitar_supresion', entity: 'usuario', entityId: actor.profileId }, tx);
        return { ticketCode: code };
      });
    },
  };
}

/** Tabla de perfil de cada rol que gestiona el administrador, para la bitácora (`entidad_afectada`). */
const PROFILE_TABLE = { hogar: 'usuario', responsable: 'responsable_empresa', personal: 'personal' } as const;
