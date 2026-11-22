import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { Accounts } from '../../domain/identity/repositories/accounts.js';
import type { OwnProfiles } from '../../domain/identity/repositories/own-profiles.js';
import { ErrorValidacion, NoEncontrado, Prohibido } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { OpenTicket } from '../support/contract.js';
import type { ProfileService } from './contract.js';

/** Perfil propio, consentimiento y solicitud de supresión (CP2.4). */
export function createProfileService(deps: {
  profiles: OwnProfiles;
  accounts: Pick<Accounts, 'recordConsent'>;
  unitOfWork: UnidadDeTrabajo;
  openTicket: OpenTicket;
  audit: RecordAudit;
}): ProfileService {
  async function getOwn(actor: Parameters<ProfileService['getOwn']>[0]) {
    const view = await deps.profiles.get(actor.role, actor.profileId);
    if (!view) throw new NoEncontrado('Cuenta no encontrada');
    return view;
  }

  return {
    getOwn,

    async updateOwn(actor, changes) {
      if (changes.firstNames === undefined && changes.lastNames === undefined && changes.phone === undefined) {
        throw new ErrorValidacion('No hay cambios', undefined, 'sin_cambios');
      }
      if (actor.role === 'administrador' && changes.phone !== undefined) {
        throw new ErrorValidacion('El administrador no tiene teléfono en su perfil', undefined, 'campo_no_editable');
      }
      await deps.unitOfWork.ejecutar(async (tx) => {
        await deps.profiles.update(actor.role, actor.profileId, changes, tx);
        await deps.audit({ actor, action: 'actualizar_perfil_propio', entity: 'perfil', entityId: actor.profileId }, tx);
      });
      return getOwn(actor);
    },

    async acceptPolicy(actor, policyVersion, meta) {
      await deps.unitOfWork.ejecutar((tx) =>
        deps.accounts.recordConsent({ authId: actor.authId, role: actor.role, policyVersion, channel: 'app', ip: meta.ip }, tx));
    },

    async requestErasure(actor, reason) {
      if (actor.role !== 'hogar') throw new Prohibido('Solo un hogar solicita la supresión por esta vía', 'prohibido');
      const message = ['Solicitud de supresión de datos del titular (D-39).', reason?.trim()].filter(Boolean).join('\n\nMotivo: ');
      return deps.unitOfWork.ejecutar(async (tx) => {
        const { code } = await deps.openTicket({ householdId: actor.profileId, type: 'otro', firstMessage: message }, tx);
        await deps.audit({ actor, action: 'solicitar_supresion', entity: 'usuario', entityId: actor.profileId }, tx);
        return { ticketCode: code };
      });
    },
  };
}
