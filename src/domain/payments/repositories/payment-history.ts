import type { PaymentMethodType } from './payment-methods.js';

/** Un pago en el historial del hogar. Nunca lleva el token de la pasarela (RS-15). */
export interface HouseholdPayment {
  paymentId: string;
  bookingId: string;
  bookingCode: string;
  state: 'pendiente' | 'aprobado' | 'rechazado' | 'reembolsado';
  chargedCents: number;
  refundedCents: number;
  methodType: PaymentMethodType;
  /** Últimos 4 dígitos del método guardado (descifrados, solo para el hogar dueño); null si el método ya no existe. */
  lastDigits: string | null;
  transactionDate: Date | null;
  createdAt: Date;
}

/** Historial de pagos del hogar (módulo payments, mandato **L**: solo lectura). Todo se filtra por el hogar dueño (RS-07). */
export interface PaymentHistoryQueries {
  listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: HouseholdPayment[]; total: number }>;
}
