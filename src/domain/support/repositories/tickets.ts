import type { Transaccion } from '../../common/unit-of-work.js';

export type TicketType = 'problema_servicio' | 'cobro_incorrecto' | 'cancelacion' | 'calidad' | 'otro';
export type TicketPriority = 'alta' | 'media' | 'baja';

/** D-38 (provisional): la prioridad la fija el servidor según el tipo. */
export const TICKET_PRIORITY: Readonly<Record<TicketType, TicketPriority>> = {
  problema_servicio: 'alta',
  cobro_incorrecto: 'alta',
  cancelacion: 'media',
  calidad: 'media',
  otro: 'baja',
};

export interface NewTicket {
  /** Exactamente uno de los dos: el hogar o el responsable que lo abre. */
  householdId?: string;
  managerId?: string;
  bookingId?: string;
  type: TicketType;
  priority: TicketPriority;
  slaDue: Date | null;
  /** Primer mensaje, del mismo autor. */
  firstMessage: string;
}

/** Tickets de soporte (módulo support, mandato **LE**). */
export interface Tickets {
  open(ticket: NewTicket, tx: Transaccion): Promise<{ ticketId: string; code: string }>;
}
