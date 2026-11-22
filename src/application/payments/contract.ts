import type { ActorContext } from '../../domain/identity/actor.js';
import type { PaymentMethod, PaymentMethodType } from '../../domain/payments/repositories/payment-methods.js';
export type { PaymentMethod, PaymentMethodType };
export { PAYMENT_METHOD_TYPES } from '../../domain/payments/repositories/payment-methods.js';

export interface NewPaymentMethodInput {
  type: PaymentMethodType;
  /** Token que devolvió la página de tokenización de la pasarela. */
  gatewayToken: string;
  lastDigits: string;
  expiry?: string;
  isDefault?: boolean;
}

/** Métodos de pago del hogar (CP3.2). El token nunca sale en ninguna respuesta; `ultimos_digitos` solo lo ve su dueño. */
export interface PaymentMethodService {
  list(actor: ActorContext): Promise<PaymentMethod[]>;
  get(actor: ActorContext, paymentMethodId: string): Promise<PaymentMethod>;
  add(actor: ActorContext, input: NewPaymentMethodInput): Promise<PaymentMethod>;
  setDefault(actor: ActorContext, paymentMethodId: string): Promise<PaymentMethod>;
  remove(actor: ActorContext, paymentMethodId: string): Promise<void>;
}

/** Controles del simulador de pasarela para sus páginas (solo con el simulador activo y fuera de producción). */
export interface GatewaySimulator {
  enabled: boolean;
  /** Página de tokenización: recibe solo los últimos 4 dígitos, nunca el número completo. */
  tokenize(lastDigits: string): string;
}
