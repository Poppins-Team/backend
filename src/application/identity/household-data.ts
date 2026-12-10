import type { OnBehalf } from '../../domain/administration/on-behalf.js';
import { ownerOf } from '../../domain/administration/on-behalf.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { GeocodingService } from '../../domain/identity/ports.js';
import type { Address, AddressInput, HouseholdData, Phone } from '../../domain/identity/repositories/household-data.js';
import { Conflict, NotFound, ValidationError } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { ResolveSector } from '../catalog/contract.js';
import type { HouseholdDataService } from './contract.js';

/** DEC-12: máximo de teléfonos por hogar. */
const MAX_PHONES = 5;

/** Lo que la bitácora guarda de una dirección y de un teléfono (sin coordenadas). */
const addressValue = (a: Address) => JSON.stringify({ alias: a.alias, calle: a.street, sector: a.sector, ciudad: a.city, principal: a.isPrimary, idSector: a.sectorId });
const phoneValue = (p: Phone) => JSON.stringify({ numero: p.number, tipo: p.type, principal: p.isPrimary });

/**
 * Direcciones y teléfonos del hogar (CP3.2). Un solo principal por tipo de dato: el primero nace principal, marcar
 * otro desmarca el anterior en la misma transacción y borrar el principal promueve al más antiguo.
 *
 * BACKEND-3 G3 (§3.1): el administrador usa estos mismos casos de uso con `onBehalf` (el hogar y el motivo); cada
 * escritura suya deja en la misma transacción la bitácora con el valor anterior, el nuevo y el motivo (§3.4).
 */
export function createHouseholdDataService(deps: {
  data: HouseholdData; unitOfWork: UnitOfWork; geocoding?: GeocodingService;
  /** BACKEND-3 G2 (D-4): el sector del catálogo de un `idSector`. */
  resolveSector?: ResolveSector;
  /** BACKEND-3 G3: bitácora de las escrituras del administrador. */
  audit?: RecordAudit;
}): HouseholdDataService {
  const notFound = (what: 'Dirección' | 'Teléfono') =>
    new NotFound(what === 'Dirección' ? 'Dirección no encontrada' : 'Teléfono no encontrado', 'not_found');

  /** La fila de bitácora de una escritura del administrador; nada si actúa el propio hogar. */
  async function auditAdmin(
    actor: ActorContext, onBehalf: OnBehalf | undefined, tx: Transaction,
    event: { action: string; entity: 'direccion' | 'telefono_usuario'; entityId: string; previousValue?: string; newValue?: string },
  ): Promise<void> {
    if (!onBehalf) return;
    if (!deps.audit) throw new Error('audit no configurado');
    await deps.audit({ actor, ...event, reason: onBehalf.reason, detail: { idUsuario: onBehalf.profileId } }, tx);
  }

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
    listAddresses: (actor, onBehalf) => deps.data.listAddresses(ownerOf(actor, onBehalf)),

    async getAddress(actor, addressId, onBehalf) {
      return (await deps.data.getAddress(ownerOf(actor, onBehalf), addressId)) ?? Promise.reject(notFound('Dirección'));
    },

    async addAddress(actor, raw, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      const resolved = await withSector(raw);
      if (resolved.sector === undefined) throw new ValidationError('Indique el sector o idSector', { campos: [{ campo: 'sector', problema: 'Obligatorio' }] }, 'validation_error');
      const input: AddressInput = { ...resolved, sector: resolved.sector };
      // Sin pin del hogar, el servidor la geocodifica (fuera de la transacción: es una llamada de red).
      const point = input.latitude !== undefined && input.latitude !== null && input.longitude !== undefined && input.longitude !== null ? null : await geocode({ street: input.street, sector: input.sector, city: input.city });
      const withPoint: AddressInput = point ? { ...input, latitude: point.latitude, longitude: point.longitude } : input;
      const id = await deps.unitOfWork.run(async (tx) => {
        const first = (await deps.data.countAddresses(owner, tx)) === 0;
        const isPrimary = first || input.isPrimary === true;
        if (isPrimary) await deps.data.clearPrimaryAddress(owner, tx);
        const created = await deps.data.addAddress(owner, { ...withPoint, isPrimary }, tx);
        if (onBehalf) {
          const after = await deps.data.getAddress(owner, created, tx);
          await auditAdmin(actor, onBehalf, tx, { action: 'crear_direccion', entity: 'direccion', entityId: created, ...(after ? { newValue: addressValue(after) } : {}) });
        }
        return created;
      });
      return (await deps.data.getAddress(owner, id))!;
    },

    async updateAddress(actor, addressId, rawChanges, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      const changes = await withSector(rawChanges);
      const current = await deps.data.getAddress(owner, addressId);
      if (!current) throw notFound('Dirección');
      // Si cambió la calle, el sector o la ciudad sin mandar un pin nuevo, el anterior ya no sirve: se geocodifica de nuevo
      // y, si no se puede, las coordenadas se borran.
      let next = changes;
      const textChanged = changes.street !== undefined || changes.sector !== undefined || changes.city !== undefined;
      if (textChanged && changes.latitude === undefined) {
        const point = await geocode({ street: changes.street ?? current.street, sector: changes.sector ?? current.sector, city: changes.city ?? current.city });
        next = { ...changes, latitude: point?.latitude ?? null, longitude: point?.longitude ?? null };
      }
      await deps.unitOfWork.run(async (tx) => {
        if (changes.isPrimary === true) await deps.data.clearPrimaryAddress(owner, tx);
        // No se puede dejar al hogar sin principal desmarcándola: solo se cambia marcando otra.
        const { isPrimary, ...rest } = next;
        const ok = await deps.data.updateAddress(owner, addressId, isPrimary === true ? { ...rest, isPrimary } : rest, tx);
        if (!ok) throw notFound('Dirección');
        if (onBehalf) {
          const after = await deps.data.getAddress(owner, addressId, tx);
          await auditAdmin(actor, onBehalf, tx, {
            action: 'editar_direccion', entity: 'direccion', entityId: addressId, previousValue: addressValue(current), ...(after ? { newValue: addressValue(after) } : {}),
          });
        }
      });
      return (await deps.data.getAddress(owner, addressId))!;
    },

    async deleteAddress(actor, addressId, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      await deps.unitOfWork.run(async (tx) => {
        const current = await deps.data.getAddress(owner, addressId);
        if (!current || !(await deps.data.deleteAddress(owner, addressId, tx))) throw notFound('Dirección');
        if (current.isPrimary) {
          const [next] = (await deps.data.listAddresses(owner)).filter((a) => a.addressId !== addressId);
          if (next) await deps.data.updateAddress(owner, next.addressId, { isPrimary: true }, tx);
        }
        await auditAdmin(actor, onBehalf, tx, { action: 'eliminar_direccion', entity: 'direccion', entityId: addressId, previousValue: addressValue(current) });
      });
    },

    listPhones: (actor, onBehalf) => deps.data.listPhones(ownerOf(actor, onBehalf)),

    async getPhone(actor, phoneId, onBehalf) {
      return (await deps.data.getPhone(ownerOf(actor, onBehalf), phoneId)) ?? Promise.reject(notFound('Teléfono'));
    },

    async addPhone(actor, input, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      const id = await deps.unitOfWork.run(async (tx) => {
        const count = await deps.data.countPhones(owner, tx);
        if (count >= MAX_PHONES) throw new Conflict(`Un hogar guarda como máximo ${MAX_PHONES} teléfonos`, 'phone_limit');
        const first = count === 0;
        const isPrimary = first || input.isPrimary === true;
        if (isPrimary) await deps.data.clearPrimaryPhone(owner, tx);
        const created = await deps.data.addPhone(owner, { ...input, isPrimary }, tx);
        if (onBehalf) {
          const after = await deps.data.getPhone(owner, created, tx);
          await auditAdmin(actor, onBehalf, tx, { action: 'crear_telefono', entity: 'telefono_usuario', entityId: created, ...(after ? { newValue: phoneValue(after) } : {}) });
        }
        return created;
      });
      return (await deps.data.getPhone(owner, id))!;
    },

    async updatePhone(actor, phoneId, changes, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      await deps.unitOfWork.run(async (tx) => {
        const before = onBehalf ? await deps.data.getPhone(owner, phoneId, tx) : null;
        if (changes.isPrimary === true) await deps.data.clearPrimaryPhone(owner, tx);
        const { isPrimary, ...rest } = changes;
        const ok = await deps.data.updatePhone(owner, phoneId, isPrimary === true ? { ...rest, isPrimary } : rest, tx);
        if (!ok) throw notFound('Teléfono');
        if (onBehalf) {
          const after = await deps.data.getPhone(owner, phoneId, tx);
          await auditAdmin(actor, onBehalf, tx, {
            action: 'editar_telefono', entity: 'telefono_usuario', entityId: phoneId,
            ...(before ? { previousValue: phoneValue(before) } : {}), ...(after ? { newValue: phoneValue(after) } : {}),
          });
        }
      });
      return (await deps.data.getPhone(owner, phoneId))!;
    },

    async deletePhone(actor, phoneId, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      await deps.unitOfWork.run(async (tx) => {
        const current = await deps.data.getPhone(owner, phoneId);
        if (!current || !(await deps.data.deletePhone(owner, phoneId, tx))) throw notFound('Teléfono');
        if (current.isPrimary) {
          const [next] = (await deps.data.listPhones(owner)).filter((p) => p.phoneId !== phoneId);
          if (next) await deps.data.updatePhone(owner, next.phoneId, { isPrimary: true }, tx);
        }
        await auditAdmin(actor, onBehalf, tx, { action: 'eliminar_telefono', entity: 'telefono_usuario', entityId: phoneId, previousValue: phoneValue(current) });
      });
    },
  };
}
