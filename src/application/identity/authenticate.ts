import type { ActorProfiles } from '../../domain/identity/repositories/actor-profiles.js';
import type { VerificadorToken } from '../../domain/identity/ports.js';
import { ROLES } from '../../domain/identity/roles.js';
import { NoAutenticado, Prohibido } from '../../shared/errors.js';
import type { Authenticate, AuthenticationResult } from './contract.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAuthenticate(deps: { tokenVerifier: VerificadorToken; profiles: ActorProfiles }): Authenticate {
  return async (rawToken: string): Promise<AuthenticationResult> => {
    const token = await deps.tokenVerifier.verificar(rawToken);
    const { rol, id_perfil } = token.appMetadata;

    if (rol === undefined && id_perfil === undefined) {
      return { kind: 'unregistered', authId: token.idAuth, aal: token.aal };
    }

    if (
      rol === undefined ||
      id_perfil === undefined ||
      !ROLES.includes(rol) ||
      typeof id_perfil !== 'string' ||
      !UUID_REGEX.test(id_perfil)
    ) {
      throw new NoAutenticado();
    }

    const profile = await deps.profiles.find(rol, id_perfil);
    if (!profile || profile.authId !== token.idAuth) {
      throw new NoAutenticado();
    }

    if (profile.accountStatus === 'suspended') {
      throw new Prohibido('No tiene acceso con esta cuenta', 'cuenta_suspendida');
    }

    const actor = {
      authId: token.idAuth,
      role: rol,
      profileId: profile.profileId,
      aal: token.aal,
      accountStatus: profile.accountStatus,
      ...(profile.companyId !== undefined ? { companyId: profile.companyId } : {}),
      ...(profile.companyStatus !== undefined ? { companyStatus: profile.companyStatus } : {}),
      ...(profile.verificationStatus !== undefined ? { verificationStatus: profile.verificationStatus } : {}),
      ...(profile.level !== undefined ? { level: profile.level } : {}),
    };

    return { kind: 'actor', actor };
  };
}
