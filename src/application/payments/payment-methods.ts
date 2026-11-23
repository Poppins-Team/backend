import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { PasarelaPago } from '../../domain/payments/payment-gateway.js';
import type { PaymentMethods } from '../../domain/payments/repositories/payment-methods.js';
import { ErrorValidacion, NoEncontrado } from '../../shared/errors.js';
import type { PaymentMethodService } from './contract.js';

/**
 * Métodos de pago del hogar (CP3.2, RN-08). El alta exige un token que la pasarela reconozca y cuyos últimos
 * dígitos coincidan: el backend nunca recibe el número de tarjeta. Un solo predeterminado por hogar.
 */
export function createPaymentMethodService(deps: { methods: PaymentMethods; gateway: Pick<PasarelaPago, 'consultarToken'>; unitOfWork: UnidadDeTrabajo }): PaymentMethodService {
  const notFound = () => new NoEncontrado('Método de pago no encontrado', 'no_encontrado');

  return {
    list: (actor) => deps.methods.list(actor.profileId),

    async get(actor, id) {
      return (await deps.methods.get(actor.profileId, id)) ?? Promise.reject(notFound());
    },

    async add(actor, input) {
      const known = await deps.gateway.consultarToken(input.gatewayToken);
      if (!known) throw new ErrorValidacion('La pasarela no reconoce el token', undefined, 'token_invalido');
      if (known.ultimosDigitos !== input.lastDigits) {
        throw new ErrorValidacion('Los últimos dígitos no coinciden con el token', undefined, 'token_no_coincide');
      }
      const id = await deps.unitOfWork.ejecutar(async (tx) => {
        const isDefault = (await deps.methods.count(actor.profileId, tx)) === 0 || input.isDefault === true;
        if (isDefault) await deps.methods.clearDefault(actor.profileId, tx);
        return deps.methods.add(actor.profileId, {
          type: input.type, gatewayToken: input.gatewayToken, lastDigits: input.lastDigits, expiry: input.expiry ?? null, isDefault,
        }, tx);
      });
      return (await deps.methods.get(actor.profileId, id))!;
    },

    async setDefault(actor, id) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (!(await deps.methods.get(actor.profileId, id))) throw notFound();
        await deps.methods.clearDefault(actor.profileId, tx);
        await deps.methods.setDefault(actor.profileId, id, tx);
      });
      return (await deps.methods.get(actor.profileId, id))!;
    },

    async remove(actor, id) {
      await deps.unitOfWork.ejecutar(async (tx) => {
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
