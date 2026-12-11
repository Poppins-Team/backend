import { fixedSettings } from '../../support/settings.js';
import { describe, expect, it } from 'vitest';
import { bodyHash, bookingCode, createBookingService } from '../../../src/application/bookings/booking-service.js';
import type { BookingInput } from '../../../src/application/bookings/contract.js';
import type { BookingDetail, Bookings, IdempotencyStore, IdempotentRecord, NewBooking } from '../../../src/domain/bookings/repositories/bookings.js';
import type { BookingSupply } from '../../../src/domain/catalog/repositories/booking-supply.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { Conflict, NotFound } from '../../../src/shared/errors.js';

/** Agendar con dobles (CP3.3): precios del servidor, retención, idempotencia y reintento de código. */
const NOW = new Date('2026-12-01T10:00:00Z');
const actor: ActorContext = { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' };
const input: BookingInput = { companyId: 'emp', categoryId: 'cat', slotId: 'cupo', addressId: 'dir', addonIds: ['ad-2', 'ad-1'] };

function setup(options: { codes?: string[]; occupy?: boolean; slotFree?: boolean; quote?: 'ok' | 'none' | 'missing' | 'inactive' | 'paused' | 'paused-addon'; itbis?: number } = {}) {
  const inserted: NewBooking[] = [];
  const stored = new Map<string, IdempotentRecord>();
  const codes = [...(options.codes ?? [])];
  const takenCodes = new Set<string>(['PP-TOMADO']);
  const bookings: Bookings = {
    insert: async (b) => {
      if (takenCodes.has(b.code)) throw new Conflict('Código de reserva repetido', 'duplicate_code');
      takenCodes.add(b.code);
      inserted.push(b);
    },
    listForHousehold: async () => ({ items: [], total: 0 }),
    getForHousehold: async (_h, id) => {
      const b = inserted.find((x) => x.bookingId === id);
      return b ? {
        bookingId: b.bookingId, code: b.code, state: 'agendada', companyId: b.companyId, companyName: 'E', categoryId: b.categoryId, categoryName: 'C',
        startsAt: b.startsAt, totalCents: b.totalCents, createdAt: NOW, slotId: b.slotId, address: b.address, rooms: b.rooms, notes: b.notes,
        categoryPriceCents: b.categoryPriceCents, addons: b.addons.map((a) => ({ ...a, name: a.addonId })), addonsSubtotalCents: b.addonsSubtotalCents,
        subtotalCents: b.subtotalCents, itbisCents: b.itbisCents, cancellationReason: null,
      } satisfies BookingDetail : null;
    },
  };
  const idempotency: IdempotencyStore = {
    find: async (key, authId, route) => stored.get(`${key}|${authId}|${route}`) ?? null,
    save: async (r) => {
      const k = `${r.key}|${r.authId}|${r.route}`;
      if (stored.has(k)) throw new Conflict('La misma petición ya está en curso', 'idempotency_in_progress');
      stored.set(k, r);
    },
  };
  const supply: BookingSupply = {
    quote: async () => (options.quote === 'none' ? null : {
      categoryName: 'Limpieza Profunda', categoryActive: options.quote !== 'inactive', servicePaused: options.quote === 'paused',
      categoryPriceCents: 150_000, durationMinutes: 120,
      addons: [{ addonId: 'ad-1', name: 'Nevera', priceCents: 25_050 }, { addonId: 'ad-2', name: 'Horno', priceCents: 30_000 }],
      pausedAddonIds: options.quote === 'paused-addon' ? ['ad-2'] : [],
      missingAddonIds: options.quote === 'missing' ? ['ad-9'] : [],
    }),
    slotStart: async () => (options.slotFree === false ? null : new Date('2026-12-05T13:00:00Z')),
    slotCompany: async () => null,
    // occupy: false = otro hogar ganó el último lugar entre la lectura y el UPDATE (la transacción se deshace).
    occupySlot: async () => options.occupy !== false,
    releaseSlot: async () => undefined,
  };
  let n = 0;
  const service = createBookingService({
    bookings, idempotency, supply,
    addresses: { getAddress: async (_a, id) => { if (id !== 'dir') throw new NotFound('Dirección no encontrada', 'not_found'); return { addressId: 'dir', alias: 'Casa', street: 'Calle 1', sector: 'Piantini', city: 'SD', isPrimary: true, latitude: 18.4861, longitude: -69.9312, sectorId: null }; } },
    // Como la base: si la unidad de trabajo lanza, se deshace lo que escribió.
    unitOfWork: {
      run: async (work) => {
        const insertedBefore = inserted.length;
        const keysBefore = new Set(stored.keys());
        try {
          return await work({ type: 'transaction' });
        } catch (e) {
          inserted.length = insertedBefore;
          for (const k of [...stored.keys()]) if (!keysBefore.has(k)) stored.delete(k);
          throw e;
        }
      },
    },
    clock: { now: () => NOW }, settings: fixedSettings({ itbisRate: options.itbis ?? 0 }),
    newCode: () => codes.shift() ?? `PP-${String(++n).padStart(6, '0')}`,
    newId: () => `reserva-${++n}`,
  });
  return { service, inserted, stored };
}

describe('agendar', () => {
  it('PR-33-001 · los precios salen de las tarifas del servidor (categoría + adicionales + ITBIS redondeado a favor del negocio) y se congelan con la dirección; vence en 25 minutos [RN-07, D-27, D-35]', async () => {
    const { service, inserted } = setup({ itbis: 18 });
    const { booking, expiresAt, replayed } = await service.book(actor, input, 'clave-0001');
    expect(replayed).toBe(false);
    expect(inserted[0]).toMatchObject({
      categoryPriceCents: 150_000, addonsSubtotalCents: 55_050, subtotalCents: 205_050, itbisCents: 36_909, totalCents: 241_959,
      address: { alias: 'Casa', street: 'Calle 1', sector: 'Piantini', city: 'SD', latitude: 18.4861, longitude: -69.9312 }, startsAt: new Date('2026-12-05T13:00:00Z'), householdId: 'hogar-1',
    });
    expect(booking.totalCents).toBe(241_959);
    expect(expiresAt).toEqual(new Date(NOW.getTime() + 25 * 60_000));
    expect(bookingCode()).toMatch(/^PP-[0-9A-HJKMNP-TV-Z]{6}$/);
  });

  it('PR-33-002 · la misma Idempotency-Key devuelve la misma reserva sin crear otra; con otro cuerpo es 409; el orden de los adicionales no cambia la huella [RN-09, RS-20]', async () => {
    const { service, inserted } = setup();
    const first = await service.book(actor, input, 'clave-0002');
    const again = await service.book(actor, { ...input, addonIds: ['ad-1', 'ad-2'] }, 'clave-0002');
    expect(again.replayed).toBe(true);
    expect(again.booking.bookingId).toBe(first.booking.bookingId);
    expect(inserted).toHaveLength(1);
    await expect(service.book(actor, { ...input, notes: 'otra cosa' }, 'clave-0002')).rejects.toMatchObject({ httpStatus: 409, code: 'idempotency_mismatch' });
    expect(bodyHash(input)).toBe(bodyHash({ ...input, addonIds: ['ad-1', 'ad-2'] }));
  });

  it('PR-33-003 · sin cupo → 409 cupo_no_disponible; empresa sin el servicio → 409; adicional no ofrecido → 400; dirección ajena → 404; nada se guarda [RN-10, RS-07, S9]', async () => {
    for (const [options, code, status] of [
      [{ occupy: false }, 'slot_unavailable', 409], [{ slotFree: false }, 'slot_unavailable', 409], [{ quote: 'none' as const }, 'service_unavailable', 409], [{ quote: 'missing' as const }, 'addon_not_offered', 400],
      [{ quote: 'inactive' as const }, 'category_inactive', 409], [{ quote: 'paused' as const }, 'service_paused', 409], [{ quote: 'paused-addon' as const }, 'service_paused', 409],
    ] as const) {
      const { service, inserted, stored } = setup(options);
      await expect(service.book(actor, input, 'clave-0003')).rejects.toMatchObject({ httpStatus: status, code: code });
      expect(inserted).toEqual([]);
      expect(stored.size).toBe(0);
    }
    await expect(setup().service.book(actor, { ...input, addressId: 'ajena' }, 'clave-0004')).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('PR-33-004 · una colisión de codigo_reserva se reintenta con otro código [§7.2]', async () => {
    const { service, inserted } = setup({ codes: ['PP-TOMADO', 'PP-LIBRE1'] });
    await service.book(actor, input, 'clave-0005');
    expect(inserted.map((b) => b.code)).toEqual(['PP-LIBRE1']);
  });
});
