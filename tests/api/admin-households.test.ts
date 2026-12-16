import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AdminHouseholdsService } from '../../src/application/identity/contract.js';
import { adminHouseholdRoutes } from '../../src/interfaces/http/routes/v1/admin-households.js';
import { ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

/**
 * PB-37 (BACKEND-3 G3): direcciones, teléfonos y métodos de pago de un hogar desde /admin. Sin red: el servicio es un
 * doble que anota lo que recibe. Se comprueba el contrato HTTP: motivo obligatorio en cada escritura, lecturas para
 * soporte y escrituras solo para superadmin y operaciones, los mismos cuerpos que usa el hogar y la tarjeta enmascarada.
 */
const HOUSEHOLD = '00000000-0000-4000-8000-0000000000aa';
const ADDRESS = '00000000-0000-4000-8000-0000000000bb';
const PHONE = '00000000-0000-4000-8000-0000000000cc';
const METHOD = '00000000-0000-4000-8000-0000000000dd';
const SECTOR = '00000000-0000-4000-8000-0000000000ee';

const address = { addressId: ADDRESS, alias: null, street: 'Calle 1', sector: 'Naco', city: 'Santo Domingo', isPrimary: true, latitude: null, longitude: null, sectorId: SECTOR };
const phone = { phoneId: PHONE, number: '809-555-0101', type: 'movil' as const, isPrimary: true };

function app() {
  const calls: unknown[][] = [];
  const record = (name: string) => async (...args: unknown[]) => { calls.push([name, ...args.slice(1)]); };
  const svc: AdminHouseholdsService = {
    create: async () => { throw new Error('no se usa aquí'); },
    update: async () => { throw new Error('no se usa aquí'); },
    listAddresses: async () => [address],
    addAddress: async (...args) => { await record('addAddress')(...args); return address; },
    updateAddress: async (...args) => { await record('updateAddress')(...args); return address; },
    deleteAddress: record('deleteAddress'),
    listPhones: async () => [phone],
    addPhone: async (...args) => { await record('addPhone')(...args); return phone; },
    updatePhone: async (...args) => { await record('updatePhone')(...args); return phone; },
    deletePhone: record('deletePhone'),
    // El dominio nunca trae el token; aun así, la respuesta solo lleva los campos de la lista blanca.
    listPaymentMethods: async () => [{
      paymentMethodId: METHOD, type: 'tarjeta_credito', lastDigits: '4242', brand: 'visa', expiry: '12/28', isDefault: true, createdAt: new Date(),
    }],
    deletePaymentMethod: record('deletePaymentMethod'),
  };
  const cases = fakeCases();
  cases.admin.households = svc;
  return { app: buildBatteryApp(adminHouseholdRoutes(cases), cases), calls };
}

const token = (name: string) => `Bearer ${[...BATTERY_ACTORS, ADMIN_AAL1].find((a) => a.name === name)!.token}`;
const base = `/api/v1/admin/cuentas/hogar/${HOUSEHOLD}`;

describe('PB-37 · datos del hogar desde el administrador', () => {
  it('PR-113-001 · PB-37 · direcciones y teléfonos: mismos cuerpos que el hogar más motivo; el caso de uso recibe el hogar, los datos y el motivo; sin motivo → 400 [BACKEND-3 G3.3, G3.4, §3.4]', async () => {
    const { app: a, calls } = app();
    const ops = token('administrador-operaciones');
    expect((await request(a).post(`${base}/direcciones`).set('Authorization', ops).send({ calle: 'Calle 1', ciudad: 'Santo Domingo', idSector: SECTOR })).status).toBe(400);
    expect((await request(a).post(`${base}/direcciones`).set('Authorization', ops).send({ calle: 'Calle 1', ciudad: 'Santo Domingo', motivo: 'Dictada por el cliente' })).status, 'sin sector ni idSector').toBe(400);

    const created = await request(a).post(`${base}/direcciones`).set('Authorization', ops).send({ calle: 'Calle 1', ciudad: 'Santo Domingo', idSector: SECTOR, motivo: 'Dictada por el cliente' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ idDireccion: ADDRESS, idSector: SECTOR });
    expect((await request(a).patch(`${base}/direcciones/${ADDRESS}`).set('Authorization', ops).send({ alias: 'Casa', motivo: 'Corrección del cliente' })).status).toBe(200);
    expect((await request(a).delete(`${base}/direcciones/${ADDRESS}`).set('Authorization', ops).send({ motivo: 'El cliente se mudó' })).status).toBe(204);
    expect((await request(a).post(`${base}/telefonos`).set('Authorization', ops).send({ numero: '809-555-0101', tipo: 'movil', motivo: 'Teléfono nuevo' })).status).toBe(201);
    expect((await request(a).patch(`${base}/telefonos/${PHONE}`).set('Authorization', ops).send({ principal: true, motivo: 'Prefiere este' })).status).toBe(200);
    expect((await request(a).delete(`${base}/telefonos/${PHONE}`).set('Authorization', ops).send({ motivo: 'Número dado de baja' })).status).toBe(204);
    // Un campo que el hogar tampoco puede mandar → 400 (RS-08), aunque venga con motivo.
    expect((await request(a).post(`${base}/telefonos`).set('Authorization', ops).send({ numero: '809-555-0101', tipo: 'movil', idUsuario: HOUSEHOLD, motivo: 'Intento de campo extra' })).status).toBe(400);

    expect(calls).toEqual([
      ['addAddress', HOUSEHOLD, { street: 'Calle 1', city: 'Santo Domingo', sectorId: SECTOR }, 'Dictada por el cliente'],
      ['updateAddress', HOUSEHOLD, ADDRESS, { alias: 'Casa' }, 'Corrección del cliente'],
      ['deleteAddress', HOUSEHOLD, ADDRESS, 'El cliente se mudó'],
      ['addPhone', HOUSEHOLD, { number: '809-555-0101', type: 'movil' }, 'Teléfono nuevo'],
      ['updatePhone', HOUSEHOLD, PHONE, { isPrimary: true }, 'Prefiere este'],
      ['deletePhone', HOUSEHOLD, PHONE, 'Número dado de baja'],
    ]);
  });

  it('PR-113-002 · PB-37 · métodos de pago: solo tipo, marca, últimos 4 dígitos y vencimiento (nunca el token); no hay alta desde el administrador; borrar pide motivo [BACKEND-3 G3.5, RS-15, §8]', async () => {
    const { app: a, calls } = app();
    const ops = token('administrador-operaciones');
    const list = await request(a).get(`${base}/metodos-pago`).set('Authorization', token('administrador-soporte'));
    expect(list.status).toBe(200);
    expect(list.body.elementos).toEqual([{ idMetodoPago: METHOD, tipo: 'tarjeta_credito', marca: 'visa', ultimosDigitos: '4242', vencimiento: '12/28', predeterminado: true }]);
    expect(JSON.stringify(list.body)).not.toMatch(/token/i);

    expect((await request(a).post(`${base}/metodos-pago`).set('Authorization', ops).send({ tipo: 'tarjeta_credito', token: `tok_${'1'.repeat(8)}`, ultimosDigitos: '4242', motivo: 'Intento de alta' })).status).toBe(404);
    expect((await request(a).delete(`${base}/metodos-pago/${METHOD}`).set('Authorization', ops).send({})).status).toBe(400);
    expect((await request(a).delete(`${base}/metodos-pago/${METHOD}`).set('Authorization', ops).send({ motivo: 'Tarjeta reportada como perdida' })).status).toBe(204);
    expect(calls).toEqual([['deletePaymentMethod', HOUSEHOLD, METHOD, 'Tarjeta reportada como perdida']]);
  });

  it('PR-113-003 · PB-37 · lecturas para superadmin, operaciones y soporte; escrituras solo superadmin y operaciones; sin aal2 → 403; otros roles → 403 [Anexo B, BACKEND-3 §3.4]', async () => {
    const { app: a, calls } = app();
    const read = (who: string) => request(a).get(`${base}/direcciones`).set('Authorization', token(who));
    const write = (who: string) => request(a).post(`${base}/telefonos`).set('Authorization', token(who)).send({ numero: '809-555-0101', tipo: 'movil', motivo: 'Teléfono nuevo' });
    for (const level of ['superadmin', 'operaciones', 'soporte']) expect((await read(`administrador-${level}`)).status, level).toBe(200);
    expect((await read('administrador-finanzas')).status).toBe(403);
    for (const level of ['soporte', 'finanzas']) expect((await write(`administrador-${level}`)).status, level).toBe(403);
    for (const role of ['hogar', 'responsable', 'personal']) expect((await write(role)).status, role).toBe(403);
    expect((await write('superadmin-aal1')).status).toBe(403);
    expect((await write('administrador-superadmin')).status).toBe(201);
    expect(calls.length).toBe(1);
  });
});
