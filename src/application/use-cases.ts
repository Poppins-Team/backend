import type { ConsultarPreparacion, ConsultarSalud } from './health/contract.js';
import type { AccountService, Authenticate, Authorize, CheckActiveSession } from './identity/contract.js';

/** Agregado de contratos que recibe la capa de interfaces (lo arma `composition/container.ts`). */
export interface CasosDeUso {
  salud: { consultar: ConsultarSalud; consultarPreparacion: ConsultarPreparacion };
  identity: { authenticate: Authenticate; authorize: Authorize; checkActiveSession: CheckActiveSession; accounts: AccountService };
}
