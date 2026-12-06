import type { ActorContext } from '../../domain/identity/actor.js';
import { ACCESS_DENIAL_MESSAGES, evaluateAccess, type AccessRequirement } from '../../domain/identity/authorization.js';
import type { ManagerActivation } from '../../domain/identity/repositories/manager-activation.js';
import { Conflict, Forbidden } from '../../shared/errors.js';
import { comparePolicyVersions } from '../../shared/policy-version.js';
import type { Authorize } from './contract.js';

/**
 * Autoriza a un actor autenticado para una ruta (CP2.2) con la política del dominio. Si el actor es un responsable
 * invitado de una empresa ya certificada, lo activa (D-30) y devuelve su contexto actualizado.
 */
export function createAuthorize(deps: {
  managerActivation: ManagerActivation;
  /** B5.11: si se da, las escrituras de hogar, personal y responsable exigen haber aceptado la versión vigente. */
  policy?: { currentVersion: string; acceptedVersion(authId: string): Promise<string | null> };
}): Authorize {
  return async (actor: ActorContext, requirement: AccessRequirement): Promise<ActorContext> => {
    const decision = evaluateAccess(actor, requirement);
    if (decision.kind === 'deny') {
      throw new Forbidden(ACCESS_DENIAL_MESSAGES[decision.code], decision.code);
    }
    if (deps.policy && requirement.method !== 'get' && requirement.skipConsent !== true && actor.role !== 'administrador') {
      const accepted = await deps.policy.acceptedVersion(actor.authId);
      // Sin constancia (cuentas anteriores a la política versionada) no se bloquea: solo a quien aceptó una versión anterior.
      if (accepted !== null && comparePolicyVersions(accepted, deps.policy.currentVersion) < 0) {
        throw new Conflict('Debe aceptar la política de privacidad vigente para continuar', 'consent_required', { versionPoliticaVigente: deps.policy.currentVersion, versionPoliticaAceptada: accepted });
      }
    }
    if (decision.kind === 'activate-manager') {
      // Si otra petición ya lo activó, `false` también deja la cuenta activa: se sigue igual.
      await deps.managerActivation.activateInvited(actor.profileId);
      return { ...actor, accountStatus: 'active' };
    }
    return actor;
  };
}
