import { describe, expect, it } from 'vitest';
import { createPaymentMethodService } from '../../../src/application/payments/payment-methods.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { NewPaymentMethod, PaymentMethod, PaymentMethods } from '../../../src/domain/payments/repositories/payment-methods.js';

/** Métodos de pago con un repositorio y una pasarela falsos (CP3.2, RN-08). */
const actor: ActorContext = { authId: 'a', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' };

function fakes() {
  const rows: (PaymentMethod & { userId: string; token: string })[] = [];
  let n = 0;
  const methods: PaymentMethods = {
    list: async (userId) => rows.filter((r) => r.userId === userId),
    get: async (userId, id) => rows.find((r) => r.userId === userId && r.paymentMethodId === id) ?? null,
    add: async (userId, m: NewPaymentMethod) => {
      const id = `m-${++n}`;
      rows.push({ userId, token: m.gatewayToken, paymentMethodId: id, type: m.type, brand: m.brand ?? null, lastDigits: m.lastDigits, expiry: m.expiry ?? null, isDefault: m.isDefault, createdAt: new Date() });
      return id;
    },
    count: async (userId) => rows.filter((r) => r.userId === userId).length,
    clearDefault: async (userId) => { for (const r of rows) if (r.userId === userId) r.isDefault = false; },
    setDefault: async (userId, id) => { const r = rows.find((x) => x.userId === userId && x.paymentMethodId === id); if (r) r.isDefault = true; return Boolean(r); },
    gatewayToken: async (userId, id) => { const r = rows.find((x) => x.userId === userId && x.paymentMethodId === id); return r ? { type: r.type, token: r.token } : null; },
    delete: async (userId, id) => { const i = rows.findIndex((x) => x.userId === userId && x.paymentMethodId === id); if (i >= 0) rows.splice(i, 1); return i >= 0; },
  };
  const vault = new Map([['tok_a', '4242'], ['tok_b', '1111']]);
  const service = createPaymentMethodService({
    methods, gateway: { queryToken: async (t) => (vault.has(t) ? { lastDigits: vault.get(t)! } : null) },
    unitOfWork: { run: (work) => work({ type: 'transaction' }) },
  });
  return { rows, service };
}

describe('métodos de pago', () => {
  it('PR-32-002 · el alta exige un token que la pasarela conozca y cuyos últimos dígitos coincidan; nada se guarda si no [RN-08, S10]', async () => {
    const { rows, service } = fakes();
    await expect(service.add(actor, { type: 'tarjeta_credito', gatewayToken: 'tok_desconocido', lastDigits: '4242' }))
      .rejects.toMatchObject({ httpStatus: 400, code: 'invalid_token' });
    await expect(service.add(actor, { type: 'tarjeta_credito', gatewayToken: 'tok_a', lastDigits: '9999' }))
      .rejects.toMatchObject({ httpStatus: 400, code: 'token_mismatch' });
    expect(rows).toEqual([]);
    const created = await service.add(actor, { type: 'tarjeta_credito', gatewayToken: 'tok_a', lastDigits: '4242' });
    expect(created).toMatchObject({ lastDigits: '4242', isDefault: true });
    expect(created).not.toHaveProperty('gatewayToken');
  });

  it('PR-103-004 · la marca de la tarjeta se guarda y se muestra; sin marca queda nula; en una transferencia la marca es 400 y no se guarda nada [M-010, CO-3]', async () => {
    const { rows, service } = fakes();
    expect(await service.add(actor, { type: 'tarjeta_credito', gatewayToken: 'tok_a', lastDigits: '4242', brand: 'visa' })).toMatchObject({ brand: 'visa' });
    expect(await service.add(actor, { type: 'tarjeta_debito', gatewayToken: 'tok_b', lastDigits: '1111' })).toMatchObject({ brand: null });
    await expect(service.add(actor, { type: 'transferencia', gatewayToken: 'tok_a', lastDigits: '4242', brand: 'visa' }))
      .rejects.toMatchObject({ httpStatus: 400, code: 'invalid_brand' });
    expect(rows).toHaveLength(2);
  });

  it('PR-32-003 · un solo predeterminado: el primero lo es, marcar otro desmarca el anterior y borrar el predeterminado promueve otro; lo ajeno es 404 [RS-07]', async () => {
    const { service } = fakes();
    const a = await service.add(actor, { type: 'tarjeta_credito', gatewayToken: 'tok_a', lastDigits: '4242' });
    const b = await service.add(actor, { type: 'tarjeta_debito', gatewayToken: 'tok_b', lastDigits: '1111' });
    expect((await service.list(actor)).map((m) => [m.paymentMethodId, m.isDefault])).toEqual([[a.paymentMethodId, true], [b.paymentMethodId, false]]);
    await service.setDefault(actor, b.paymentMethodId);
    expect((await service.list(actor)).filter((m) => m.isDefault).map((m) => m.paymentMethodId)).toEqual([b.paymentMethodId]);
    await service.remove(actor, b.paymentMethodId);
    expect((await service.list(actor)).map((m) => [m.paymentMethodId, m.isDefault])).toEqual([[a.paymentMethodId, true]]);
    const other: ActorContext = { ...actor, profileId: 'hogar-2' };
    await expect(service.get(other, a.paymentMethodId)).rejects.toMatchObject({ httpStatus: 404 });
    await expect(service.remove(other, a.paymentMethodId)).rejects.toMatchObject({ httpStatus: 404 });
  });
});
