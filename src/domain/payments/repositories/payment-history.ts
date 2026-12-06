import type { CardBrand, PaymentMethodType } from './payment-methods.js';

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
  /** Marca de la tarjeta del método guardado; null si es una transferencia, es anterior a M-010 o ya no existe. */
  brand: CardBrand | null;
  transactionDate: Date | null;
  createdAt: Date;
  /** La empresa de la reserva (B5.9). */
  company?: { companyId: string; tradeName: string };
}

/** Historial de pagos del hogar (módulo payments, mandato **L**: solo lectura). Todo se filtra por el hogar dueño (RS-07). */
export interface PaymentHistoryQueries {
  listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: HouseholdPayment[]; total: number }>;
}
