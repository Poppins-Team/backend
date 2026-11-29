import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { PaymentGateway } from '../../domain/payments/payment-gateway.js';
import type { PaymentMethods } from '../../domain/payments/repositories/payment-methods.js';
import { ValidationError, NotFound } from '../../shared/errors.js';
import type { PaymentMethodService } from './contract.js';

/**
 * Métodos de pago del hogar (CP3.2, RN-08). El alta exige un token que la pasarela reconozca y cuyos últimos
 * dígitos coincidan: el backend nunca recibe el número de tarjeta. Un solo predeterminado por hogar.
 */
export function createPaymentMethodService(deps: { methods: PaymentMethods; gateway: Pick<PaymentGateway, 'queryToken'>; unitOfWork: UnitOfWork }): PaymentMethodService {
  const notFound = () => new NotFound('Método de pago no encontrado', 'not_found');

  return {
    list: (actor) => deps.methods.list(actor.profileId),

    async get(actor, id) {
      return (await deps.methods.get(actor.profileId, id)) ?? Promise.reject(notFound());
    },

    async add(actor, input) {
      const known = await deps.gateway.queryToken(input.gatewayToken);
      if (!known) throw new ValidationError('La pasarela no reconoce el token', undefined, 'invalid_token');
      if (known.lastDigits !== input.lastDigits) {
        throw new ValidationError('Los últimos dígitos no coinciden con el token', undefined, 'token_mismatch');
      }
      if (input.brand !== undefined && input.type === 'transferencia') {
        throw new ValidationError('La marca solo aplica a tarjetas', undefined, 'invalid_brand');
      }
      const id = await deps.unitOfWork.run(async (tx) => {
        const isDefault = (await deps.methods.count(actor.profileId, tx)) === 0 || input.isDefault === true;
        if (isDefault) await deps.methods.clearDefault(actor.profileId, tx);
        return deps.methods.add(actor.profileId, {
          type: input.type, gatewayToken: input.gatewayToken, lastDigits: input.lastDigits, brand: input.brand ?? null, expiry: input.expiry ?? null, isDefault,
        }, tx);
      });
      return (await deps.methods.get(actor.profileId, id))!;
    },

    async setDefault(actor, id) {
      await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.methods.get(actor.profileId, id))) throw notFound();
        await deps.methods.clearDefault(actor.profileId, tx);
        await deps.methods.setDefault(actor.profileId, id, tx);
      });
      return (await deps.methods.get(actor.profileId, id))!;
    },

    async remove(actor, id) {
      await deps.unitOfWork.run(async (tx) => {
        const current = await deps.methods.get(actor.profileId, id);
        if (!current || !(await deps.methods.delete(actor.profileId, id, tx))) throw notFound();
        if (current.isDefault) {
          const [next] = (await deps.methods.list(actor.profileId)).filter((m) => m.paymentMethodId !== id);
          if (next) await deps.methods.setDefault(actor.profileId, next.paymentMethodId, tx);
        }
      });
    },
  };
}
