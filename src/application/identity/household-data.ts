import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { HouseholdData } from '../../domain/identity/repositories/household-data.js';
import { NoEncontrado } from '../../shared/errors.js';
import type { HouseholdDataService } from './contract.js';

/**
 * Direcciones y teléfonos del hogar (CP3.2). Un solo principal por tipo de dato: el primero nace principal, marcar
 * otro desmarca el anterior en la misma transacción y borrar el principal promueve al más antiguo.
 */
export function createHouseholdDataService(deps: { data: HouseholdData; unitOfWork: UnidadDeTrabajo }): HouseholdDataService {
  const notFound = (what: 'Dirección' | 'Teléfono') =>
    new NoEncontrado(what === 'Dirección' ? 'Dirección no encontrada' : 'Teléfono no encontrado', 'no_encontrado');

  return {
    listAddresses: (actor) => deps.data.listAddresses(actor.profileId),

    async getAddress(actor, addressId) {
      return (await deps.data.getAddress(actor.profileId, addressId)) ?? Promise.reject(notFound('Dirección'));
    },

    async addAddress(actor, input) {
      const id = await deps.unitOfWork.ejecutar(async (tx) => {
        const first = (await deps.data.countAddresses(actor.profileId, tx)) === 0;
        const isPrimary = first || input.isPrimary === true;
        if (isPrimary) await deps.data.clearPrimaryAddress(actor.profileId, tx);
        return deps.data.addAddress(actor.profileId, { ...input, isPrimary }, tx);
      });
      return (await deps.data.getAddress(actor.profileId, id))!;
    },

    async updateAddress(actor, addressId, changes) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (changes.isPrimary === true) await deps.data.clearPrimaryAddress(actor.profileId, tx);
        // No se puede dejar al hogar sin principal desmarcándola: solo se cambia marcando otra.
        const { isPrimary, ...rest } = changes;
        const ok = await deps.data.updateAddress(actor.profileId, addressId, isPrimary === true ? { ...rest, isPrimary } : rest, tx);
        if (!ok) throw notFound('Dirección');
      });
      return (await deps.data.getAddress(actor.profileId, addressId))!;
    },

    async deleteAddress(actor, addressId) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        const current = await deps.data.getAddress(actor.profileId, addressId);
        if (!current || !(await deps.data.deleteAddress(actor.profileId, addressId, tx))) throw notFound('Dirección');
        if (current.isPrimary) {
          const [next] = (await deps.data.listAddresses(actor.profileId)).filter((a) => a.addressId !== addressId);
          if (next) await deps.data.updateAddress(actor.profileId, next.addressId, { isPrimary: true }, tx);
        }
      });
    },

    listPhones: (actor) => deps.data.listPhones(actor.profileId),

    async getPhone(actor, phoneId) {
      return (await deps.data.getPhone(actor.profileId, phoneId)) ?? Promise.reject(notFound('Teléfono'));
    },

    async addPhone(actor, input) {
      const id = await deps.unitOfWork.ejecutar(async (tx) => {
        const first = (await deps.data.countPhones(actor.profileId, tx)) === 0;
        const isPrimary = first || input.isPrimary === true;
        if (isPrimary) await deps.data.clearPrimaryPhone(actor.profileId, tx);
        return deps.data.addPhone(actor.profileId, { ...input, isPrimary }, tx);
      });
      return (await deps.data.getPhone(actor.profileId, id))!;
    },

    async updatePhone(actor, phoneId, changes) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (changes.isPrimary === true) await deps.data.clearPrimaryPhone(actor.profileId, tx);
        const { isPrimary, ...rest } = changes;
        const ok = await deps.data.updatePhone(actor.profileId, phoneId, isPrimary === true ? { ...rest, isPrimary } : rest, tx);
        if (!ok) throw notFound('Teléfono');
      });
      return (await deps.data.getPhone(actor.profileId, phoneId))!;
    },

    async deletePhone(actor, phoneId) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        const current = await deps.data.getPhone(actor.profileId, phoneId);
        if (!current || !(await deps.data.deletePhone(actor.profileId, phoneId, tx))) throw notFound('Teléfono');
        if (current.isPrimary) {
          const [next] = (await deps.data.listPhones(actor.profileId)).filter((p) => p.phoneId !== phoneId);
          if (next) await deps.data.updatePhone(actor.profileId, next.phoneId, { isPrimary: true }, tx);
        }
      });
    },
  };
}
