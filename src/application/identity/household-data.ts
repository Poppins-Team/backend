import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { GeocodingService } from '../../domain/identity/ports.js';
import type { AddressInput, HouseholdData } from '../../domain/identity/repositories/household-data.js';
import { Conflict, NotFound, ValidationError } from '../../shared/errors.js';
import type { ResolveSector } from '../catalog/contract.js';
import type { HouseholdDataService } from './contract.js';

/** DEC-12: máximo de teléfonos por hogar. */
const MAX_PHONES = 5;

/**
 * Direcciones y teléfonos del hogar (CP3.2). Un solo principal por tipo de dato: el primero nace principal, marcar
 * otro desmarca el anterior en la misma transacción y borrar el principal promueve al más antiguo.
 */
export function createHouseholdDataService(deps: {
  data: HouseholdData; unitOfWork: UnitOfWork; geocoding?: GeocodingService;
  /** BACKEND-3 G2 (D-4): el sector del catálogo de un `idSector`. */
  resolveSector?: ResolveSector;
}): HouseholdDataService {
  const notFound = (what: 'Dirección' | 'Teléfono') =>
    new NotFound(what === 'Dirección' ? 'Dirección no encontrada' : 'Teléfono no encontrado', 'not_found');

  /** Coordenadas del servidor para una dirección sin pin; si falla o no hay servicio, la dirección queda sin coordenadas. */
  async function geocode(address: { street: string; sector: string; city: string }): Promise<{ latitude: number; longitude: number } | null> {
    try {
      return (await deps.geocoding?.geocode(address)) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * D-4: con `sectorId`, el texto del sector es el nombre del catálogo; si cambia el texto sin `sectorId`, la dirección
   * deja de apuntar al catálogo (el id ya no describe el texto).
   */
  async function withSector<T extends { sector?: string; sectorId?: string | null }>(input: T): Promise<T> {
    if (typeof input.sectorId === 'string') {
      if (!deps.resolveSector) throw new Error('resolveSector no configurado');
      const s = await deps.resolveSector(input.sectorId);
      return { ...input, sector: s.name, sectorId: s.sectorId };
    }
    return input.sector !== undefined && input.sectorId === undefined ? { ...input, sectorId: null } : input;
  }

  return {
    listAddresses: (actor) => deps.data.listAddresses(actor.profileId),

    async getAddress(actor, addressId) {
      return (await deps.data.getAddress(actor.profileId, addressId)) ?? Promise.reject(notFound('Dirección'));
    },

    async addAddress(actor, raw) {
      const resolved = await withSector(raw);
      if (resolved.sector === undefined) throw new ValidationError('Indique el sector o idSector', { campos: [{ campo: 'sector', problema: 'Obligatorio' }] }, 'validation_error');
      const input: AddressInput = { ...resolved, sector: resolved.sector };
      // Sin pin del hogar, el servidor la geocodifica (fuera de la transacción: es una llamada de red).
      const point = input.latitude !== undefined && input.latitude !== null && input.longitude !== undefined && input.longitude !== null ? null : await geocode({ street: input.street, sector: input.sector, city: input.city });
      const withPoint: AddressInput = point ? { ...input, latitude: point.latitude, longitude: point.longitude } : input;
      const id = await deps.unitOfWork.run(async (tx) => {
        const first = (await deps.data.countAddresses(actor.profileId, tx)) === 0;
        const isPrimary = first || input.isPrimary === true;
        if (isPrimary) await deps.data.clearPrimaryAddress(actor.profileId, tx);
        return deps.data.addAddress(actor.profileId, { ...withPoint, isPrimary }, tx);
      });
      return (await deps.data.getAddress(actor.profileId, id))!;
    },

    async updateAddress(actor, addressId, rawChanges) {
      const changes = await withSector(rawChanges);
      // Si cambió la calle, el sector o la ciudad sin mandar un pin nuevo, el anterior ya no sirve: se geocodifica de nuevo
      // y, si no se puede, las coordenadas se borran.
      let next = changes;
      const textChanged = changes.street !== undefined || changes.sector !== undefined || changes.city !== undefined;
      if (textChanged && changes.latitude === undefined) {
        const current = await deps.data.getAddress(actor.profileId, addressId);
        if (!current) throw notFound('Dirección');
        const point = await geocode({ street: changes.street ?? current.street, sector: changes.sector ?? current.sector, city: changes.city ?? current.city });
        next = { ...changes, latitude: point?.latitude ?? null, longitude: point?.longitude ?? null };
      }
      await deps.unitOfWork.run(async (tx) => {
        if (changes.isPrimary === true) await deps.data.clearPrimaryAddress(actor.profileId, tx);
        // No se puede dejar al hogar sin principal desmarcándola: solo se cambia marcando otra.
        const { isPrimary, ...rest } = next;
        const ok = await deps.data.updateAddress(actor.profileId, addressId, isPrimary === true ? { ...rest, isPrimary } : rest, tx);
        if (!ok) throw notFound('Dirección');
      });
      return (await deps.data.getAddress(actor.profileId, addressId))!;
    },

    async deleteAddress(actor, addressId) {
      await deps.unitOfWork.run(async (tx) => {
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
      const id = await deps.unitOfWork.run(async (tx) => {
        const count = await deps.data.countPhones(actor.profileId, tx);
        if (count >= MAX_PHONES) throw new Conflict(`Un hogar guarda como máximo ${MAX_PHONES} teléfonos`, 'phone_limit');
        const first = count === 0;
        const isPrimary = first || input.isPrimary === true;
        if (isPrimary) await deps.data.clearPrimaryPhone(actor.profileId, tx);
        return deps.data.addPhone(actor.profileId, { ...input, isPrimary }, tx);
      });
      return (await deps.data.getPhone(actor.profileId, id))!;
    },

    async updatePhone(actor, phoneId, changes) {
      await deps.unitOfWork.run(async (tx) => {
        if (changes.isPrimary === true) await deps.data.clearPrimaryPhone(actor.profileId, tx);
        const { isPrimary, ...rest } = changes;
        const ok = await deps.data.updatePhone(actor.profileId, phoneId, isPrimary === true ? { ...rest, isPrimary } : rest, tx);
        if (!ok) throw notFound('Teléfono');
      });
      return (await deps.data.getPhone(actor.profileId, phoneId))!;
    },

    async deletePhone(actor, phoneId) {
      await deps.unitOfWork.run(async (tx) => {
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
