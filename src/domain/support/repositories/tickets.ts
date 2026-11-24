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

export type TicketState = 'abierto' | 'en_proceso' | 'respondido' | 'resuelto';

export interface TicketSummary {
  ticketId: string;
  code: string;
  type: TicketType;
  priority: TicketPriority;
  state: TicketState;
  bookingId: string | null;
  slaDue: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TicketMessage {
  messageId: string;
  /** Quién lo escribió: el hogar, un responsable de empresa o soporte. Nunca se expone el id del administrador. */
  author: 'hogar' | 'empresa' | 'soporte';
  content: string;
  createdAt: Date;
}

export interface TicketDetail extends TicketSummary {
  resolution: string | null;
  resolvedAt: Date | null;
  messages: TicketMessage[];
}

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
  listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }>;
  /** Null si no existe o no es del hogar (RS-07: un ticket ajeno es 404). */
  getForHousehold(householdId: string, ticketId: string, tx?: Transaccion): Promise<TicketDetail | null>;
  addHouseholdMessage(ticketId: string, householdId: string, content: string, tx: Transaccion): Promise<TicketMessage>;
  /** Tickets de la empresa: los que abrieron sus responsables y los de sus reservas (§6.5, CP4.5). */
  listForCompany(companyId: string, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }>;
  /** Null si no existe o no es de la empresa (RS-07). */
  getForCompany(companyId: string, ticketId: string, tx?: Transaccion): Promise<TicketDetail | null>;
  addManagerMessage(ticketId: string, managerId: string, content: string, tx: Transaccion): Promise<TicketMessage>;
}

/** Tickets vistos y atendidos por soporte (módulo support, mandato **LE**, CP6.4). */
export interface AdminTickets {
  /** Soporte (CP6.4): todos los tickets, por estado, prioridad y SLA (`vencido` o que vence antes de `warnUntil`). */
  listForAdmin(filter: { state?: TicketState; priority?: TicketPriority; sla?: 'vencido' | 'por_vencer' }, now: Date, warnUntil: Date, page: { limit: number; offset: number }): Promise<{ items: AdminTicketSummary[]; total: number }>;
  getForAdmin(ticketId: string, tx?: Transaccion): Promise<AdminTicketDetail | null>;
  /** Bloquea el ticket para una acción de soporte. */
  lockForAdmin(ticketId: string, tx: Transaccion): Promise<{ state: TicketState; householdId: string | null; managerId: string | null } | null>;
  /** Asigna el administrador y lo pasa a `en_proceso`. */
  assign(ticketId: string, adminId: string, tx: Transaccion): Promise<void>;
  /** Mensaje de soporte: el ticket pasa a `respondido`. */
  addAdminMessage(ticketId: string, adminId: string, content: string, tx: Transaccion): Promise<TicketMessage>;
  resolve(ticketId: string, resolution: string, tx: Transaccion): Promise<void>;
}

export interface AdminTicketSummary extends TicketSummary {
  /** Quién lo abrió. */
  openedBy: 'hogar' | 'empresa';
  assignedAdminId: string | null;
}

export interface AdminTicketDetail extends TicketDetail {
  openedBy: 'hogar' | 'empresa';
  householdId: string | null;
  managerId: string | null;
  assignedAdminId: string | null;
}
