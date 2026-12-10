import type { RequestHandler } from 'express';
import type { z } from 'zod';
import type {
  Address, AddressInput, HouseholdDataService, NewAddress, Phone, PhoneInput, ReverseGeocodingService,
} from '../../../../application/identity/contract.js';
import type { PreferencesService } from '../../../../application/notifications/contract.js';
import type { GatewaySimulator, PaymentMethod, PaymentMethodService } from '../../../../application/payments/contract.js';
import { NotFound } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  addressChangeSchema, paymentMethodChangeSchema, preferencesChangeSchema, phoneChangeSchema, tokenizeQuerySchema,
  newAddressSchema, newPaymentMethodSchema, newPhoneSchema, reverseGeocodingQuerySchema,
} from '../../schemas/household/household.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

/** Datos del hogar (CP3.2). Respuestas con claves en español; nunca el token de la pasarela (RS-15). */
export const toAddress = (a: Address) => ({ idDireccion: a.addressId, alias: a.alias, calle: a.street, sector: a.sector, ciudad: a.city, principal: a.isPrimary, latitud: a.latitude, longitud: a.longitude, idSector: a.sectorId });
export const toPhone = (p: Phone) => ({ idTelefono: p.phoneId, numero: p.number, tipo: p.type, principal: p.isPrimary });
const toMethod = (m: PaymentMethod) => ({
  idMetodoPago: m.paymentMethodId, tipo: m.type, ultimosDigitos: m.lastDigits, marca: m.brand, vencimiento: m.expiry, predeterminado: m.isDefault,
  fechaCreacion: m.createdAt.toISOString(),
});

/** Cuerpo validado → dirección nueva o cambios (también los usa el administrador, BACKEND-3 G3). */
export const newAddressInput = (b: z.infer<typeof newAddressSchema>): NewAddress => ({
  street: b.calle, city: b.ciudad, ...(b.sector !== undefined ? { sector: b.sector } : {}), ...(b.idSector !== undefined ? { sectorId: b.idSector } : {}),
  ...(b.alias !== undefined ? { alias: b.alias } : {}), ...(b.principal !== undefined ? { isPrimary: b.principal } : {}),
  ...(b.latitud !== undefined && b.longitud !== undefined ? { latitude: b.latitud, longitude: b.longitud } : {}),
});
export const addressChanges = (b: z.infer<typeof addressChangeSchema>): Partial<AddressInput> => ({
  ...(b.alias !== undefined ? { alias: b.alias } : {}), ...(b.calle !== undefined ? { street: b.calle } : {}),
  ...(b.sector !== undefined ? { sector: b.sector } : {}), ...(b.ciudad !== undefined ? { city: b.ciudad } : {}),
  ...(b.idSector !== undefined ? { sectorId: b.idSector } : {}),
  ...(b.principal ? { isPrimary: true } : {}),
  ...(b.latitud !== undefined && b.longitud !== undefined ? { latitude: b.latitud, longitude: b.longitud } : {}),
});
export const newPhoneInput = (b: z.infer<typeof newPhoneSchema>): PhoneInput =>
  ({ number: b.numero, type: b.tipo, ...(b.principal !== undefined ? { isPrimary: b.principal } : {}) });
export const phoneChanges = (b: z.infer<typeof phoneChangeSchema>): Partial<PhoneInput> => ({
  ...(b.numero !== undefined ? { number: b.numero } : {}), ...(b.tipo !== undefined ? { type: b.tipo } : {}), ...(b.principal ? { isPrimary: true } : {}),
});

export function addressesController(data: HouseholdDataService) {
  const list: RequestHandler = async (_req, res) => { res.json({ elementos: (await data.listAddresses(getActor(res))).map(toAddress) }); };
  const get: RequestHandler = async (req, res) => { res.json(toAddress(await data.getAddress(getActor(res), resourceId(req)))); };
  const create: RequestHandler = async (req, res) => {
    const created = await data.addAddress(getActor(res), newAddressInput(parseBody(newAddressSchema, req)));
    res.status(201).json(toAddress(created));
  };
  const update: RequestHandler = async (req, res) => {
    const id = resourceId(req);
    res.json(toAddress(await data.updateAddress(getActor(res), id, addressChanges(parseBody(addressChangeSchema, req)))));
  };
  const remove: RequestHandler = async (req, res) => { await data.deleteAddress(getActor(res), resourceId(req)); res.status(204).end(); };
  return { list, get, create, update, remove };
}

export function phonesController(data: HouseholdDataService) {
  const list: RequestHandler = async (_req, res) => { res.json({ elementos: (await data.listPhones(getActor(res))).map(toPhone) }); };
  const get: RequestHandler = async (req, res) => { res.json(toPhone(await data.getPhone(getActor(res), resourceId(req)))); };
  const create: RequestHandler = async (req, res) => {
    res.status(201).json(toPhone(await data.addPhone(getActor(res), newPhoneInput(parseBody(newPhoneSchema, req)))));
  };
  const update: RequestHandler = async (req, res) => {
    const id = resourceId(req);
    res.json(toPhone(await data.updatePhone(getActor(res), id, phoneChanges(parseBody(phoneChangeSchema, req)))));
  };
  const remove: RequestHandler = async (req, res) => { await data.deletePhone(getActor(res), resourceId(req)); res.status(204).end(); };
  return { list, get, create, update, remove };
}

export function paymentMethodsController(methods: PaymentMethodService) {
  const list: RequestHandler = async (_req, res) => { res.json({ elementos: (await methods.list(getActor(res))).map(toMethod) }); };
  const get: RequestHandler = async (req, res) => { res.json(toMethod(await methods.get(getActor(res), resourceId(req)))); };
  const create: RequestHandler = async (req, res) => {
    const b = parseBody(newPaymentMethodSchema, req);
    res.status(201).json(toMethod(await methods.add(getActor(res), {
      type: b.tipo, gatewayToken: b.token, lastDigits: b.ultimosDigitos, ...(b.marca !== undefined ? { brand: b.marca } : {}),
      ...(b.vencimiento !== undefined ? { expiry: b.vencimiento } : {}), ...(b.predeterminado !== undefined ? { isDefault: b.predeterminado } : {}),
    })));
  };
  const update: RequestHandler = async (req, res) => {
    const id = resourceId(req);
    parseBody(paymentMethodChangeSchema, req);
    res.json(toMethod(await methods.setDefault(getActor(res), id)));
  };
  const remove: RequestHandler = async (req, res) => { await methods.remove(getActor(res), resourceId(req)); res.status(204).end(); };
  return { list, get, create, update, remove };
}

export function preferencesController(preferences: PreferencesService) {
  const toList = (items: { event: string; active: boolean }[]) => ({ elementos: items.map((p) => ({ tipo: p.event, activo: p.active })) });
  const list: RequestHandler = async (_req, res) => { res.json(toList(await preferences.list(getActor(res)))); };
  const update: RequestHandler = async (req, res) => {
    const b = parseBody(preferencesChangeSchema, req);
    res.json(toList(await preferences.update(getActor(res), b.preferencias.map((p) => ({ event: p.tipo, active: p.activo })))));
  };
  return { list, update };
}

/** `GET /pasarela-simulada/tokenizar`: existe solo con el simulador activo y fuera de producción (D-13). */
export function tokenizeController(simulator: GatewaySimulator): RequestHandler {
  return async (req, res) => {
    if (!simulator.enabled) throw new NotFound('Ruta no encontrada', 'route_not_found');
    const q = parseQuery(tokenizeQuerySchema, req);
    res.json({ token: await simulator.tokenize(q.ultimos), ultimosDigitos: q.ultimos });
  };
}

/** `GET /hogar/geocodificacion/inversa` (CO-8): calle, sector y ciudad sugeridos para el pin del hogar. */
export function reverseGeocodingController(svc: ReverseGeocodingService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(reverseGeocodingQuerySchema, req);
    const s = await svc.reverse(getActor(res), { latitude: q.latitud, longitude: q.longitud });
    res.json({ calle: s.street, sector: s.sector, ciudad: s.city });
  };
}
