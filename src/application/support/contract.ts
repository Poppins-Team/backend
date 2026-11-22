import type { Transaccion } from '../../domain/common/unit-of-work.js';
import type { TicketType } from '../../domain/support/repositories/tickets.js';
export type { TicketType };

export interface OpenTicketInput {
  /** Exactamente uno de los dos: el hogar o el responsable que lo abre. */
  householdId?: string;
  managerId?: string;
  bookingId?: string;
  type: TicketType;
  firstMessage: string;
}

/** Contrato del módulo support: abre un ticket; la prioridad y el SLA los fija el servidor (D-38). */
export type OpenTicket = (input: OpenTicketInput, tx: Transaccion) => Promise<{ ticketId: string; code: string }>;
