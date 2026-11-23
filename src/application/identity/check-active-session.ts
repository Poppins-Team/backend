import type { AdministradorAuth } from '../../domain/identity/ports.js';
import { NoAutenticado } from '../../shared/errors.js';
import type { CheckActiveSession } from './contract.js';

export function createCheckActiveSession(deps: { authAdmin: Pick<AdministradorAuth, 'sesionActiva'> }): CheckActiveSession {
  return async (token: string): Promise<void> => {
    const activa = await deps.authAdmin.sesionActiva(token);
    if (!activa) {
      throw new NoAutenticado('La sesión ya no es válida', 'sesion_revocada');
    }
  };
}
