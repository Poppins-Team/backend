import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `metodo_pago_tipo`. */
export const PAYMENT_METHOD_TYPES = ['tarjeta_credito', 'tarjeta_debito', 'transferencia'] as const;
export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];

/** M-010: marcas de tarjeta que se guardan (CHECK `ck_metodo_pago_marca`). */
export const CARD_BRANDS = ['visa', 'mastercard', 'american_express', 'otra'] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

/** Lo que ve el hogar dueño. Nunca el token de la pasarela (RS-15). */
export interface PaymentMethod {
  paymentMethodId: string;
  type: PaymentMethodType;
  /** Descifrado: solo se entrega al hogar dueño. */
  lastDigits: string | null;
  /** M-010: nula en transferencias y en métodos anteriores a la migración. */
  brand: CardBrand | null;
  expiry: string | null;
  isDefault: boolean;
  createdAt: Date;
}

export interface NewPaymentMethod {
  type: PaymentMethodType;
  /** Token de la bóveda de la pasarela; el repositorio lo cifra. Nunca un número de tarjeta (RN-08). */
  gatewayToken: string;
  lastDigits: string;
  brand?: CardBrand | null;
  expiry?: string | null;
  isDefault: boolean;
}

/** Métodos de pago (módulo payments, mandato **LE**). Todo se filtra por el hogar dueño (RS-07). */
export interface PaymentMethods {
  list(userId: string): Promise<PaymentMethod[]>;
  get(userId: string, paymentMethodId: string): Promise<PaymentMethod | null>;
  add(userId: string, method: NewPaymentMethod, tx: Transaction): Promise<string>;
  count(userId: string, tx: Transaction): Promise<number>;
  clearDefault(userId: string, tx: Transaction): Promise<void>;
  setDefault(userId: string, paymentMethodId: string, tx: Transaction): Promise<boolean>;
  /** Token descifrado de un método propio, solo para cobrar con la pasarela; nunca sale por la API (RS-15). */
  gatewayToken(userId: string, paymentMethodId: string): Promise<{ type: PaymentMethodType; token: string } | null>;
  /** `pago.id_metodo_pago` queda nulo por la FK; el tipo congelado del pago se conserva. */
  delete(userId: string, paymentMethodId: string, tx: Transaction): Promise<boolean>;
}
