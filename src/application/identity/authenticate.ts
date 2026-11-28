import type { ActorProfiles } from '../../domain/identity/repositories/actor-profiles.js';
import type { TokenVerifier } from '../../domain/identity/ports.js';
import { ROLES } from '../../domain/identity/roles.js';
import { Unauthenticated, Forbidden } from '../../shared/errors.js';
import type { Authenticate, AuthenticationResult } from './contract.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAuthenticate(deps: { tokenVerifier: TokenVerifier; profiles: ActorProfiles }): Authenticate {
  return async (rawToken: string): Promise<AuthenticationResult> => {
    const token = await deps.tokenVerifier.verify(rawToken);
    const { rol: role, id_perfil } = token.appMetadata;

    if (role === undefined && id_perfil === undefined) {
      return { kind: 'unregistered', authId: token.idAuth, aal: token.aal };
    }

    if (
      role === undefined ||
      id_perfil === undefined ||
      !ROLES.includes(role) ||
      typeof id_perfil !== 'string' ||
      !UUID_REGEX.test(id_perfil)
    ) {
      throw new Unauthenticated();
    }

    const profile = await deps.profiles.find(role, id_perfil);
    if (!profile || profile.authId !== token.idAuth) {
      throw new Unauthenticated();
    }

    if (profile.accountStatus === 'suspended') {
      throw new Forbidden('No tiene acceso con esta cuenta', 'account_suspended');
    }

    const actor = {
      authId: token.idAuth,
      role: role,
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
