import type { AdminAccountDetail, AdminAccountQueries } from '../../domain/identity/repositories/account-queries.js';
import type { Rol } from '../../domain/identity/roles.js';
import { NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { AccountService, AdminAccountsService } from './contract.js';

export interface AdminAccountsDeps {
  queries: AdminAccountQueries;
  accounts: AccountService;
}

/**
 * Cuentas y administradores desde /admin (CP6.2). Las lecturas son del repositorio L; toda escritura va por el
 * servicio de cuentas, que aplica la jerarquía de §6.2 contra el objetivo leído de la base y deja la bitácora.
 */
export function createAdminAccountsService(deps: AdminAccountsDeps): AdminAccountsService {
  async function detail(role: Rol, profileId: string): Promise<AdminAccountDetail> {
    const d = await deps.queries.detail(role, profileId);
    if (!d) throw new NoEncontrado('Cuenta no encontrada', 'cuenta_no_encontrada');
    return d;
  }

  return {
    async list(_actor, q) {
      const page = normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });
      const r = await deps.queries.list(
        { ...(q.role ? { role: q.role } : {}), ...(q.state ? { state: q.state } : {}), ...(q.q ? { q: q.q } : {}) },
        { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    get: (_actor, role, profileId) => detail(role, profileId),

    async suspend(actor, role, profileId) {
      await deps.accounts.suspend(actor, { role, profileId });
      return detail(role, profileId);
    },

    async reactivate(actor, role, profileId) {
      await deps.accounts.reactivate(actor, { role, profileId });
      return detail(role, profileId);
    },

    editCredentials: (actor, role, profileId, changes) => deps.accounts.editCredentials(actor, { role, profileId }, changes),

    remove: (actor, role, profileId) => deps.accounts.remove(actor, { role, profileId }),

    async createAdmin(actor, input) {
      const { profileId } = await deps.accounts.create(actor, { ...input, role: 'administrador' });
      return detail('administrador', profileId);
    },

    async changeAdminLevel(actor, adminId, level) {
      await deps.accounts.changeAdminLevel(actor, adminId, level);
      return detail('administrador', adminId);
    },
  };
}
