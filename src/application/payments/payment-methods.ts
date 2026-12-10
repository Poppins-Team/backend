import { ownerOf } from '../../domain/administration/on-behalf.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { PaymentGateway } from '../../domain/payments/payment-gateway.js';
import type { PaymentMethods } from '../../domain/payments/repositories/payment-methods.js';
import { ValidationError, NotFound, Forbidden } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { PaymentMethodService } from './contract.js';

/** Solo el dueño agrega un método o cambia el predeterminado: el administrador no tokeniza a nombre de nadie (§8). */
function householdOnly(actor: ActorContext): string {
  if (actor.role === 'administrador') throw new Forbidden('El administrador no crea métodos de pago a nombre del cliente', 'forbidden');
  return actor.profileId;
}

/**
 * Métodos de pago del hogar (CP3.2, RN-08). El alta exige un token que la pasarela reconozca y cuyos últimos
 * dígitos coincidan: el backend nunca recibe el número de tarjeta. Un solo predeterminado por hogar.
 *
 * BACKEND-3 G3: el administrador lista y borra con `onBehalf`; el borrado deja la bitácora con el tipo y la marca
 * (nunca los últimos dígitos, que van cifrados: RS-15).
 */
export function createPaymentMethodService(deps: {
  methods: PaymentMethods; gateway: Pick<PaymentGateway, 'queryToken'>; unitOfWork: UnitOfWork;
  /** BACKEND-3 G3: bitácora del borrado por un administrador. */
  audit?: RecordAudit;
}): PaymentMethodService {
  const notFound = () => new NotFound('Método de pago no encontrado', 'not_found');

  return {
    list: (actor, onBehalf) => deps.methods.list(ownerOf(actor, onBehalf)),

    async get(actor, id, onBehalf) {
      return (await deps.methods.get(ownerOf(actor, onBehalf), id)) ?? Promise.reject(notFound());
    },

    async add(actor, input) {
      const owner = householdOnly(actor);
      const known = await deps.gateway.queryToken(input.gatewayToken);
      if (!known) throw new ValidationError('La pasarela no reconoce el token', undefined, 'invalid_token');
      if (known.lastDigits !== input.lastDigits) {
        throw new ValidationError('Los últimos dígitos no coinciden con el token', undefined, 'token_mismatch');
      }
      if (input.brand !== undefined && input.type === 'transferencia') {
        throw new ValidationError('La marca solo aplica a tarjetas', undefined, 'invalid_brand');
      }
      const id = await deps.unitOfWork.run(async (tx) => {
        const isDefault = (await deps.methods.count(owner, tx)) === 0 || input.isDefault === true;
        if (isDefault) await deps.methods.clearDefault(owner, tx);
        return deps.methods.add(owner, {
          type: input.type, gatewayToken: input.gatewayToken, lastDigits: input.lastDigits, brand: input.brand ?? null, expiry: input.expiry ?? null, isDefault,
        }, tx);
      });
      return (await deps.methods.get(owner, id))!;
    },

    async setDefault(actor, id) {
      const owner = householdOnly(actor);
      await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.methods.get(owner, id))) throw notFound();
        await deps.methods.clearDefault(owner, tx);
        await deps.methods.setDefault(owner, id, tx);
      });
      return (await deps.methods.get(owner, id))!;
    },

    async remove(actor, id, onBehalf) {
      const owner = ownerOf(actor, onBehalf);
      await deps.unitOfWork.run(async (tx) => {
        const current = await deps.methods.get(owner, id);
        if (!current || !(await deps.methods.delete(owner, id, tx))) throw notFound();
        if (current.isDefault) {
          const [next] = (await deps.methods.list(owner)).filter((m) => m.paymentMethodId !== id);
          if (next) await deps.methods.setDefault(owner, next.paymentMethodId, tx);
        }
        if (onBehalf) {
          if (!deps.audit) throw new Error('audit no configurado');
          await deps.audit({
            actor, action: 'eliminar_metodo_pago', entity: 'metodo_pago', entityId: id, reason: onBehalf.reason,
            previousValue: JSON.stringify({ tipo: current.type, marca: current.brand, predeterminado: current.isDefault }),
            detail: { idUsuario: onBehalf.profileId },
          }, tx);
        }
      });
    },
  };
}
