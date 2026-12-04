import type { AuthAdmin } from '../../domain/identity/ports.js';
import { Unauthenticated } from '../../shared/errors.js';
import type { CheckActiveSession } from './contract.js';

export function createCheckActiveSession(deps: { authAdmin: Pick<AuthAdmin, 'activeSession'> }): CheckActiveSession {
  return async (token: string): Promise<void> => {
    const active = await deps.authAdmin.activeSession(token);
    if (!active) {
      throw new Unauthenticated('La sesión ya no es válida', 'session_revoked');
    }
  };
}
