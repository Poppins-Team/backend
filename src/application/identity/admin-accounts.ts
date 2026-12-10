import type { AdminAccountDetail, AdminAccountQueries } from '../../domain/identity/repositories/account-queries.js';
import type { HouseholdData } from '../../domain/identity/repositories/household-data.js';
import type { Role } from '../../domain/identity/roles.js';
import { NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { AccountService, AdminAccountsService } from './contract.js';

export interface AdminAccountsDeps {
  queries: AdminAccountQueries;
  accounts: AccountService;
  /** BACKEND-3 G3.6: direcciones y teléfonos en el detalle de un hogar. */
  households?: Pick<HouseholdData, 'listAddresses' | 'listPhones'>;
}

/**
 * Cuentas y administradores desde /admin (CP6.2). Las lecturas son del repositorio L; toda escritura va por el
 * servicio de cuentas, que aplica la jerarquía de §6.2 contra el objetivo leído de la base y deja la bitácora.
 */
export function createAdminAccountsService(deps: AdminAccountsDeps): AdminAccountsService {
  async function detail(role: Role, profileId: string): Promise<AdminAccountDetail> {
    const d = await deps.queries.detail(role, profileId);
    if (!d) throw new NotFound('Cuenta no encontrada', 'account_not_found');
    if (role !== 'hogar' || !deps.households) return d;
    const [addresses, phones] = await Promise.all([deps.households.listAddresses(profileId), deps.households.listPhones(profileId)]);
    return { ...d, addresses, phones };
  }

  return {
    async list(_actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const r = await deps.queries.list(
        {
          ...(q.role ? { role: q.role } : {}), ...(q.state ? { state: q.state } : {}), ...(q.q ? { q: q.q } : {}),
          ...(q.companyId ? { companyId: q.companyId } : {}), ...(q.level ? { level: q.level } : {}),
          ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}),
          ...(q.sort ? { sort: q.sort } : {}), ...(q.direction ? { direction: q.direction } : {}),
        },
        { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    get: (_actor, role, profileId) => detail(role, profileId),

    async suspend(actor, role, profileId, options) {
      await deps.accounts.suspend(actor, { role, profileId }, options);
      return detail(role, profileId);
    },

    async reactivate(actor, role, profileId) {
      await deps.accounts.reactivate(actor, { role, profileId });
      return detail(role, profileId);
    },

    editCredentials: (actor, role, profileId, changes) => deps.accounts.editCredentials(actor, { role, profileId }, changes),

    remove: (actor, role, profileId, options) => deps.accounts.remove(actor, { role, profileId }, options),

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
