import type { OnBehalf } from '../../domain/administration/on-behalf.js';
import type { Accounts } from '../../domain/identity/repositories/accounts.js';
import { NotFound, ValidationError } from '../../shared/errors.js';
import type { PaymentMethodService } from '../payments/contract.js';
import type {
  AccountService, AdminAccountsService, AdminHouseholdsService, HouseholdDataService, ProfileService,
} from './contract.js';

export interface AdminHouseholdsDeps {
  accounts: AccountService;
  accountRecords: Pick<Accounts, 'find'>;
  profile: Pick<ProfileService, 'updateOnBehalf'>;
  householdData: HouseholdDataService;
  paymentMethods: Pick<PaymentMethodService, 'list' | 'remove'>;
  adminAccounts: Pick<AdminAccountsService, 'get'>;
}

/**
 * BACKEND-3 G3: gestión de hogares desde /admin. Ninguna regla se escribe dos veces (§3.1): el alta va por el servicio
 * de cuentas (D-1, sin contraseña), los nombres y el teléfono por el perfil, el correo por el cambio de credenciales, y
 * las direcciones, los teléfonos y los métodos de pago por los mismos casos de uso que usa el hogar, con `onBehalf`.
 * Antes de cada operación se comprueba que el hogar exista (404 `account_not_found` si no).
 */
export function createAdminHouseholdsService(deps: AdminHouseholdsDeps): AdminHouseholdsService {
  async function household(householdId: string, reason = ''): Promise<OnBehalf> {
    if (!(await deps.accountRecords.find('hogar', householdId))) throw new NotFound('Cuenta no encontrada', 'account_not_found');
    return { profileId: householdId, reason };
  }

  return {
    async create(actor, input, reason) {
      const created = await deps.accounts.create(actor, {
        role: 'hogar', email: input.email, firstNames: input.firstNames, lastNames: input.lastNames,
        policyVersion: input.policyVersion, ...(input.phone ? { phone: input.phone } : {}), reason,
      });
      return { detail: await deps.adminAccounts.get(actor, 'hogar', created.profileId), passwordSetupSent: created.passwordSetupSent === true };
    },

    async update(actor, householdId, changes, reason) {
      const { email, ...profile } = changes;
      if (email === undefined && profile.firstNames === undefined && profile.lastNames === undefined && profile.phone === undefined) {
        throw new ValidationError('No hay cambios', undefined, 'no_changes');
      }
      const onBehalf = await household(householdId, reason);
      // El correo primero: tiene su propia compensación con Auth (mismo camino que el cambio de credenciales, G3.2).
      if (email !== undefined) await deps.accounts.editCredentials(actor, { role: 'hogar', profileId: householdId }, { email }, reason);
      if (profile.firstNames !== undefined || profile.lastNames !== undefined || profile.phone !== undefined) {
        await deps.profile.updateOnBehalf(actor, 'hogar', onBehalf, profile);
      }
      return deps.adminAccounts.get(actor, 'hogar', householdId);
    },

    listAddresses: async (actor, householdId) => deps.householdData.listAddresses(actor, await household(householdId)),
    addAddress: async (actor, householdId, input, reason) => deps.householdData.addAddress(actor, input, await household(householdId, reason)),
    updateAddress: async (actor, householdId, addressId, changes, reason) =>
      deps.householdData.updateAddress(actor, addressId, changes, await household(householdId, reason)),
    deleteAddress: async (actor, householdId, addressId, reason) => deps.householdData.deleteAddress(actor, addressId, await household(householdId, reason)),

    listPhones: async (actor, householdId) => deps.householdData.listPhones(actor, await household(householdId)),
    addPhone: async (actor, householdId, input, reason) => deps.householdData.addPhone(actor, input, await household(householdId, reason)),
    updatePhone: async (actor, householdId, phoneId, changes, reason) =>
      deps.householdData.updatePhone(actor, phoneId, changes, await household(householdId, reason)),
    deletePhone: async (actor, householdId, phoneId, reason) => deps.householdData.deletePhone(actor, phoneId, await household(householdId, reason)),

    listPaymentMethods: async (actor, householdId) => deps.paymentMethods.list(actor, await household(householdId)),
    deletePaymentMethod: async (actor, householdId, methodId, reason) =>
      deps.paymentMethods.remove(actor, methodId, await household(householdId, reason)),
  };
}

