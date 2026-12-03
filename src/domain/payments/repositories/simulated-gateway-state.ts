import type { Cents } from '../../../shared/money.js';

/** Un cobro tal como lo guarda la pasarela simulada. Las fechas van en ISO 8601. */
export interface SimulatedTransaction {
  amount: Cents;
  result: 'pendiente' | 'aprobado' | 'rechazado';
  date: string | null;
  expiresAt: string;
  refunded: Cents;
  /** Referencia de reembolso → monto: repetir una referencia no reembolsa dos veces. */
  refunds: Record<string, Cents>;
}

/**
 * Estado compartido de la pasarela simulada (módulo payments, mandato **LE**, `interno.pasarela_simulada`, M-011).
 * Hace falta cuando hay más de un proceso (API y worker, o varias instancias serverless). No es un dato del negocio:
 * representa lo que una pasarela real guardaría en su propio sistema. Nunca contiene números de tarjeta.
 */
export interface SimulatedGatewayState {
  findTransaction(reference: string): Promise<SimulatedTransaction | null>;
  saveTransaction(reference: string, transaction: SimulatedTransaction): Promise<void>;
  /** Últimos 4 dígitos asociados a un token de la bóveda simulada. */
  findToken(token: string): Promise<string | null>;
  saveToken(token: string, lastDigits: string): Promise<void>;
}
