import type { Cents } from '../../shared/money.js';

/** Resultado de un intento según la pasarela. `pendiente`: el hogar aún no termina en la página alojada. */
export type GatewayResult = 'aprobado' | 'rechazado' | 'pendiente';

export interface PaymentSessionData {
  /** Referencia única del intento (RN-09); es la clave de idempotencia ante la pasarela. */
  reference: string;
  amount: Cents;
  currency: 'DOP';
  description: string;
  /** Token de un método guardado (si se paga con uno). Nunca un número de tarjeta. */
  methodToken?: string;
}

export interface PaymentSession {
  reference: string;
  /** Página alojada de la pasarela donde el hogar introduce o confirma el pago. */
  pageUrl: string;
  expiresAt: Date;
}

/** Contenido de una notificación con la firma ya comprobada. */
export interface VerifiedNotification {
  reference: string;
  result: 'aprobado' | 'rechazado';
}

export interface TransactionStatus {
  reference: string;
  result: GatewayResult;
  amount: Cents | null;
  date: Date | null;
}

export interface RefundData {
  reference: string;
  /** Identificador único del reembolso: repetir la misma petición no reembolsa dos veces. */
  refundReference: string;
  amount: Cents;
}

/**
 * Puerto `PaymentGateway` (§5.4, D-13, RS-20). La app nunca confirma un pago: solo cuenta la notificación firmada
 * seguida de la consulta de servidor a servidor.
 * - `verifyNotification` lanza `Unauthenticated('firma_invalida')` si la firma no coincide o está vencida.
 * - Las demás operaciones lanzan `ExternalServiceUnavailable` si la pasarela no responde.
 */
export interface PaymentGateway {
  createSession(data: PaymentSessionData): Promise<PaymentSession>;
  verifyNotification(rawBody: string, signatureHeader: string | undefined): VerifiedNotification;
  query(reference: string): Promise<TransactionStatus>;
  refund(data: RefundData): Promise<{ result: 'aprobado' | 'rechazado'; refundReference: string }>;
  /**
   * Datos de un token de su bóveda (CP3.2): los últimos dígitos que la pasarela asoció al tokenizar, o null si no
   * conoce el token. El backend no confía en los dígitos que manda el cliente sin contrastarlos.
   */
  queryToken(token: string): Promise<{ lastDigits: string } | null>;
}
