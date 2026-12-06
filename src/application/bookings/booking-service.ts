import type { SettingsProvider } from '../administration/contract.js';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { BookingDetail, Bookings, IdempotencyStore } from '../../domain/bookings/repositories/bookings.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Clock } from '../../shared/clock.js';
import { Conflict, ValidationError, isAppError, NotFound } from '../../shared/errors.js';
import { percentOf } from '../../shared/money.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { HouseholdDataService } from '../identity/contract.js';
import { HOLD_MINUTES, type BookingInput, type BookingService } from './contract.js';

export const BOOK_ROUTE = 'POST /hogar/reservas';
const IDEMPOTENCY_TTL_MS = 24 * 3_600_000;
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** `codigo_reserva` = `PP-` + 6 caracteres base32 Crockford (§7.2). */
export function bookingCode(): string {
  return `PP-${Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;
}

/** Huella estable del cuerpo: el mismo pedido con las claves en otro orden da la misma huella. */
export function bodyHash(input: BookingInput): string {
  const canonical = {
    companyId: input.companyId, categoryId: input.categoryId, slotId: input.slotId, addressId: input.addressId,
    addonIds: [...input.addonIds].sort(), rooms: input.rooms ?? null, notes: input.notes ?? null,
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface BookingServiceDeps {
  bookings: Bookings;
  idempotency: IdempotencyStore;
  supply: CatalogBookingSupply;
  addresses: Pick<HouseholdDataService, 'getAddress'>;
  unitOfWork: UnitOfWork;
  clock: Clock;
  /** D-27: el porcentaje de ITBIS sale de los parámetros generales (18 por defecto, DC-1). */
  settings: SettingsProvider;
  newCode?: () => string;
  newId?: () => string;
}

/**
 * Agendar (CP3.3, §7.1, RF-04): en una sola unidad de trabajo se bloquea el cupo de forma atómica, se calculan los
 * precios en el servidor (RN-07) y se congelan con la dirección; la misma `Idempotency-Key` nunca crea dos reservas.
 */
const slotTaken = () => new Conflict('El cupo ya no está disponible', 'slot_unavailable');

/** El valor de un resultado de `Promise.allSettled`, o lanza su error. */
function settled<T>(r: PromiseSettledResult<T>): T {
  if (r.status === 'rejected') throw r.reason;
  return r.value;
}

export function createBookingService(deps: BookingServiceDeps): BookingService {
  const newCode = deps.newCode ?? bookingCode;
  const newId = deps.newId ?? randomUUID;
  const expiresAt = (b: BookingDetail) => (b.state === 'agendada' ? new Date(b.createdAt.getTime() + HOLD_MINUTES * 60_000) : null);

  async function replay(actor: ActorContext, bookingId: string) {
    const booking = await deps.bookings.getForHousehold(actor.profileId, bookingId);
    if (!booking) throw new NotFound('Reserva no encontrada', 'booking_not_found');
    return { booking, expiresAt: expiresAt(booking), replayed: true };
  }

  async function findStored(actor: ActorContext, key: string, hash: string) {
    const stored = await deps.idempotency.find(key, actor.authId, BOOK_ROUTE);
    if (!stored || stored.expiresAt.getTime() <= deps.clock.now().getTime()) return null;
    if (stored.bodyHash !== hash) {
      throw new Conflict('La Idempotency-Key ya se usó con otro pedido', 'idempotency_mismatch');
    }
    return replay(actor, (stored.response as { bookingId: string }).bookingId);
  }

  return {
    async book(actor, input, key) {
      const hash = bodyHash(input);
      // Las cuatro lecturas son independientes: van en paralelo (CP8.2, ~3 idas y vueltas menos hasta la base). Los
      // resultados se revisan en el orden de siempre para que el error que gana no cambie (idempotencia, dirección,
      // tarifa, cupo).
      const [storedResult, addressResult, quoteResult, slotResult] = await Promise.allSettled([
        findStored(actor, key, hash),
        deps.addresses.getAddress(actor, input.addressId),
        deps.supply.quote(input.companyId, input.categoryId, input.addonIds),
        deps.supply.slotStart(input.slotId, input.companyId),
      ]);
      const previous = settled(storedResult);
      if (previous) return previous;
      const address = settled(addressResult);
      const quote = settled(quoteResult);
      if (!quote) throw new Conflict('La empresa no ofrece ese servicio ahora', 'service_unavailable');
      if (!quote.categoryActive) throw new Conflict('Esa categoría ya no está disponible', 'category_inactive');
      if (quote.servicePaused || quote.pausedAddonIds.length > 0) {
        throw new Conflict('La empresa tiene pausado ese servicio o alguno de los adicionales', 'service_paused');
      }
      if (quote.missingAddonIds.length > 0) {
        throw new ValidationError('La empresa no ofrece algún adicional pedido', { adicionales: quote.missingAddonIds }, 'addon_not_offered');
      }
      const startsAt = settled(slotResult);
      if (!startsAt) throw slotTaken();

      // RN-07: todo lo calcula el servidor desde las tarifas vigentes; se ignora cualquier monto del cliente.
      const addonsSubtotalCents = quote.addons.reduce((sum, a) => sum + a.priceCents, 0);
      const subtotalCents = quote.categoryPriceCents + addonsSubtotalCents;
      const itbisCents = percentOf(subtotalCents, (await deps.settings.current()).itbisRate, 'arriba');
      const bookingId = newId();

      for (let attempt = 1; ; attempt++) {
        try {
          // DEF-82-01: el cupo se ocupa AL FINAL. El UPDATE bloquea la fila hasta el commit; antes iba primero y la
          // retenía durante el insert y la idempotencia (~4 idas y vueltas): bajo carga, las reservas del mismo cupo
          // esperaban ese bloqueo con una conexión del pool tomada. La FK de la reserva al cupo no choca con el UPDATE.
          await deps.unitOfWork.run(async (tx) => {
            await deps.bookings.insert({
              bookingId, code: newCode(), householdId: actor.profileId, companyId: input.companyId, categoryId: input.categoryId, categoryName: quote.categoryName,
              slotId: input.slotId, address: { alias: address.alias, street: address.street, sector: address.sector, city: address.city, latitude: address.latitude, longitude: address.longitude },
              rooms: input.rooms ?? null, notes: input.notes ?? null, startsAt,
              categoryPriceCents: quote.categoryPriceCents, addons: quote.addons.map((a) => ({ addonId: a.addonId, name: a.name, priceCents: a.priceCents })),
              addonsSubtotalCents, subtotalCents, itbisCents, totalCents: subtotalCents + itbisCents,
            }, tx);
            await deps.idempotency.save({
              key, authId: actor.authId, route: BOOK_ROUTE, bodyHash: hash, status: 201, response: { bookingId },
              expiresAt: new Date(deps.clock.now().getTime() + IDEMPOTENCY_TTL_MS),
            }, tx);
            if (!(await deps.supply.occupySlot(input.slotId, input.companyId, startsAt, tx))) throw slotTaken();
          });
          break;
        } catch (e) {
          // Otra petición con la misma clave ganó: se devuelve su resultado (la transacción de esta se deshizo).
          if (isAppError(e) && e.code === 'idempotency_in_progress') {
            const winner = await findStored(actor, key, hash);
            if (winner) return winner;
          }
          // §7.2: colisión de código, se reintenta con otro.
          if (isAppError(e) && e.code === 'duplicate_code' && attempt < 3) continue;
          throw e;
        }
      }

      const booking = (await deps.bookings.getForHousehold(actor.profileId, bookingId))!;
      return { booking, expiresAt: expiresAt(booking), replayed: false };
    },

    async list(actor, filter) {
      const { page, limit, offset } = normalizePagination({
        ...(filter.page !== undefined ? { page: filter.page } : {}), ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
      });
      const r = await deps.bookings.listForHousehold(actor.profileId, { ...(filter.state ? { state: filter.state } : {}), limit: limit, offset: offset });
      return { items: r.items, page: page, limit: limit, total: r.total };
    },

    async get(actor, bookingId) {
      const booking = await deps.bookings.getForHousehold(actor.profileId, bookingId);
      if (!booking) throw new NotFound('Reserva no encontrada', 'booking_not_found');
      return { booking, expiresAt: expiresAt(booking) };
    },
  };
}
