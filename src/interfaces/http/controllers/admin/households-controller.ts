import type { RequestHandler } from 'express';
import type { AdminHouseholdsService } from '../../../../application/identity/contract.js';
import type { PaymentMethod } from '../../../../application/payments/contract.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import { householdChangeSchema, newHouseholdSchema } from '../../schemas/admin/households.schema.js';
import { addressChangeSchema, newAddressSchema, newPhoneSchema, phoneChangeSchema } from '../../schemas/household/household.schema.js';
import { parseBody } from '../../validation.js';
import {
  addressChanges, newAddressInput, newPhoneInput, phoneChanges, toAddress, toPhone,
} from '../household/household-controller.js';
import { toDetail } from './accounts-controller.js';

/** G3.5: lo que ve el administrador de un método de pago. Nunca el token (RS-15). */
const toAdminMethod = (m: PaymentMethod) => ({
  idMetodoPago: m.paymentMethodId, tipo: m.type, marca: m.brand, ultimosDigitos: m.lastDigits, vencimiento: m.expiry, predeterminado: m.isDefault,
});

/**
 * BACKEND-3 G3: hogares desde /admin. Los cuerpos son los mismos que usa el hogar (§3.1); `motivo` ya lo validó y
 * quitó el middleware, y llega con `getAdminReason`.
 */
export function adminHouseholdsController(svc: AdminHouseholdsService) {
  const household = (req: Parameters<RequestHandler>[0]) => resourceId(req);

  const create: RequestHandler = async (req, res) => {
    const b = parseBody(newHouseholdSchema, req);
    const r = await svc.create(getActor(res), {
      firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, policyVersion: b.versionPolitica, ...(b.telefono ? { phone: b.telefono } : {}),
    }, getAdminReason(res));
    res.status(201).json({ ...toDetail(r.detail), correoEnviado: r.passwordSetupSent });
  };

  const update: RequestHandler = async (req, res) => {
    const id = household(req);
    const b = parseBody(householdChangeSchema, req);
    res.json(toDetail(await svc.update(getActor(res), id, {
      ...(b.nombres !== undefined ? { firstNames: b.nombres } : {}), ...(b.apellidos !== undefined ? { lastNames: b.apellidos } : {}),
      ...(b.telefono !== undefined ? { phone: b.telefono } : {}), ...(b.correo !== undefined ? { email: b.correo } : {}),
    }, getAdminReason(res))));
  };

  const listAddresses: RequestHandler = async (req, res) => {
    res.json({ elementos: (await svc.listAddresses(getActor(res), household(req))).map(toAddress) });
  };
  const addAddress: RequestHandler = async (req, res) => {
    const id = household(req);
    const input = newAddressInput(parseBody(newAddressSchema, req));
    res.status(201).json(toAddress(await svc.addAddress(getActor(res), id, input, getAdminReason(res))));
  };
  const updateAddress: RequestHandler = async (req, res) => {
    const id = household(req);
    const addressId = resourceId(req, 'idDireccion');
    const changes = addressChanges(parseBody(addressChangeSchema, req));
    res.json(toAddress(await svc.updateAddress(getActor(res), id, addressId, changes, getAdminReason(res))));
  };
  const deleteAddress: RequestHandler = async (req, res) => {
    await svc.deleteAddress(getActor(res), household(req), resourceId(req, 'idDireccion'), getAdminReason(res));
    res.status(204).end();
  };

  const listPhones: RequestHandler = async (req, res) => {
    res.json({ elementos: (await svc.listPhones(getActor(res), household(req))).map(toPhone) });
  };
  const addPhone: RequestHandler = async (req, res) => {
    const id = household(req);
    const input = newPhoneInput(parseBody(newPhoneSchema, req));
    res.status(201).json(toPhone(await svc.addPhone(getActor(res), id, input, getAdminReason(res))));
  };
  const updatePhone: RequestHandler = async (req, res) => {
    const id = household(req);
    const phoneId = resourceId(req, 'idTelefono');
    const changes = phoneChanges(parseBody(phoneChangeSchema, req));
    res.json(toPhone(await svc.updatePhone(getActor(res), id, phoneId, changes, getAdminReason(res))));
  };
  const deletePhone: RequestHandler = async (req, res) => {
    await svc.deletePhone(getActor(res), household(req), resourceId(req, 'idTelefono'), getAdminReason(res));
    res.status(204).end();
  };

  const listPaymentMethods: RequestHandler = async (req, res) => {
    res.json({ elementos: (await svc.listPaymentMethods(getActor(res), household(req))).map(toAdminMethod) });
  };
  const deletePaymentMethod: RequestHandler = async (req, res) => {
    await svc.deletePaymentMethod(getActor(res), household(req), resourceId(req, 'idMetodoPago'), getAdminReason(res));
    res.status(204).end();
  };

  return {
    create, update, listAddresses, addAddress, updateAddress, deleteAddress,
    listPhones, addPhone, updatePhone, deletePhone, listPaymentMethods, deletePaymentMethod,
  };
}
