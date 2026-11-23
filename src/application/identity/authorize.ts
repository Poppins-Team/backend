import type { ActorContext } from '../../domain/identity/actor.js';
import { ACCESS_DENIAL_MESSAGES, evaluateAccess, type AccessRequirement } from '../../domain/identity/authorization.js';
import type { ManagerActivation } from '../../domain/identity/repositories/manager-activation.js';
import { Prohibido } from '../../shared/errors.js';
import type { Authorize } from './contract.js';

/**
 * Autoriza a un actor autenticado para una ruta (CP2.2) con la política del dominio. Si el actor es un responsable
 * invitado de una empresa ya certificada, lo activa (D-30) y devuelve su contexto actualizado.
 */
export function createAuthorize(deps: { managerActivation: ManagerActivation }): Authorize {
  return async (actor: ActorContext, requirement: AccessRequirement): Promise<ActorContext> => {
    const decision = evaluateAccess(actor, requirement);
    if (decision.kind === 'deny') {
      throw new Prohibido(ACCESS_DENIAL_MESSAGES[decision.code], decision.code);
    }
    if (decision.kind === 'activate-manager') {
      // Si otra petición ya lo activó, `false` también deja la cuenta activa: se sigue igual.
      await deps.managerActivation.activateInvited(actor.profileId);
      return { ...actor, accountStatus: 'active' };
    }
    return actor;
  };
}
