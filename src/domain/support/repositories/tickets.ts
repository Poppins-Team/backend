import type { SortDirection } from '../../../shared/list-query.js';
import type { Transaction } from '../../common/unit-of-work.js';

export type TicketType = 'problema_servicio' | 'cobro_incorrecto' | 'cancelacion' | 'calidad' | 'otro' | 'solicitud_categoria';
export type TicketPriority = 'alta' | 'media' | 'baja';

/** D-38 (provisional): la prioridad la fija el servidor según el tipo. */
export const TICKET_PRIORITY: Readonly<Record<TicketType, TicketPriority>> = {
  problema_servicio: 'alta',
  cobro_incorrecto: 'alta',
  cancelacion: 'media',
  calidad: 'media',
  otro: 'baja',
  /** Una empresa pide una categoría que el catálogo no tiene (DEC-17): lo atiende operaciones. */
  solicitud_categoria: 'baja',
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
  /** BACKEND-3 G7 (M-021): el administrador que lo abrió a nombre del hogar o del responsable. */
  createdByAdmin?: string;
}

/** Tickets de soporte (módulo support, mandato **LE**). */
export interface Tickets {
  open(ticket: NewTicket, tx: Transaction): Promise<{ ticketId: string; code: string }>;
  listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }>;
  /** Null si no existe o no es del hogar (RS-07: un ticket ajeno es 404). */
  getForHousehold(householdId: string, ticketId: string, tx?: Transaction): Promise<TicketDetail | null>;
  addHouseholdMessage(ticketId: string, householdId: string, content: string, tx: Transaction): Promise<TicketMessage>;
  /** Tickets de la empresa: los que abrieron sus responsables y los de sus reservas (§6.5, CP4.5). */
  /** `codeLike` ya viene escapado (texto literal); `types` son los tipos cuyo nombre legible coincide con la búsqueda. */
  listForCompany(companyId: string, filter: { state?: TicketState; codeLike?: string; types?: TicketType[] }, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }>;
  /** Null si no existe o no es de la empresa (RS-07). */
  getForCompany(companyId: string, ticketId: string, tx?: Transaction): Promise<TicketDetail | null>;
  addManagerMessage(ticketId: string, managerId: string, content: string, tx: Transaction): Promise<TicketMessage>;
}

/** Tickets vistos y atendidos por soporte (módulo support, mandato **LE**, CP6.4). */
export interface AdminTicketFilter {
  state?: TicketState;
  priority?: TicketPriority;
  sla?: 'vencido' | 'por_vencer';
  /** Los que abrió un responsable de esa empresa o son de una reserva de esa empresa. */
  companyId?: string;
  type?: TicketType;
  openedBy?: 'hogar' | 'empresa';
  /** Código del ticket, exacto (sin mayúsculas). */
  code?: string;
  assignedAdminId?: string;
  from?: Date;
  to?: Date;
  sort?: 'createdAt' | 'slaDue' | 'priority';
  direction?: SortDirection;
}

export interface AdminTickets {
  /** Soporte (CP6.4): todos los tickets, por estado, prioridad y SLA (`vencido` o que vence antes de `warnUntil`). */
  listForAdmin(filter: AdminTicketFilter, now: Date, warnUntil: Date, page: { limit: number; offset: number }): Promise<{ items: AdminTicketSummary[]; total: number }>;
  getForAdmin(ticketId: string, tx?: Transaction): Promise<AdminTicketDetail | null>;
  /** Bloquea el ticket para una acción de soporte. */
  lockForAdmin(ticketId: string, tx: Transaction): Promise<{ state: TicketState; householdId: string | null; managerId: string | null } | null>;
  /** Asigna el administrador y lo pasa a `en_proceso`. */
  assign(ticketId: string, adminId: string, tx: Transaction): Promise<void>;
  /** Mensaje de soporte: el ticket pasa a `respondido`. */
  addAdminMessage(ticketId: string, adminId: string, content: string, tx: Transaction): Promise<TicketMessage>;
  resolve(ticketId: string, resolution: string, tx: Transaction): Promise<void>;
  /** BACKEND-3 G6 (D-2, D-3): quién abrió el ticket (el hogar, o la empresa de su responsable) y de qué reserva es. */
  author(ticketId: string, tx?: Transaction): Promise<TicketAuthor | null>;
}

/** BACKEND-3 G7: cambios del administrador sobre un ticket ya abierto. */
export interface AdminTicketChanges {
  /**
   * Reabre un ticket resuelto: vuelve a `abierto` (o a `en_proceso` si ya tiene administrador asignado) y borra la
   * resolución; el SLA no cambia.
   */
  reopen(ticketId: string, tx: Transaction): Promise<void>;
  /**
   * Cambia tipo y prioridad y fija `sla_vencimiento = fecha_creacion + horas` (null: sin SLA). Si el vencimiento cambia
   * se borra el aviso de SLA, como en `TicketSla.recalculate`.
   */
  reclassify(ticketId: string, change: { type: TicketType; priority: TicketPriority; slaHours: number | null }, tx: Transaction): Promise<void>;
}

/** El autor de un ticket: exactamente uno de `householdId` y `companyId` (M-019). */
export interface TicketAuthor {
  householdId: string | null;
  companyId: string | null;
  bookingId: string | null;
}

export interface AdminTicketSummary extends TicketSummary {
  /** Quién lo abrió. */
  openedBy: 'hogar' | 'empresa';
  assignedAdminId: string | null;
  /** Empresa relacionada: la del responsable o de la reserva (o null si no hay empresa). */
  company: { companyId: string; tradeName: string } | null;
}

export interface AdminTicketDetail extends TicketDetail {
  openedBy: 'hogar' | 'empresa';
  householdId: string | null;
  managerId: string | null;
  assignedAdminId: string | null;
  /** Empresa relacionada: la del responsable o de la reserva (o null si no hay empresa). */
  company: { companyId: string; tradeName: string } | null;
}

/**
 * SLA de los tickets (módulo support, mandato **LE**, DEC-07): se recalcula cuando el administrador cambia las horas y se
 * avisa una sola vez cuando está por vencer.
 */
export interface TicketSla {
  /**
   * Fija `sla_vencimiento = fecha_creacion + horas` en los tickets no resueltos de esa prioridad (null: sin SLA) y borra su
   * aviso, porque el plazo cambió. Devuelve cuántos tickets cambió.
   */
  recalculate(priority: TicketPriority, hours: number | null, tx: Transaction): Promise<number>;
  /** No resueltos, sin aviso, que vencen entre `from` (incluido) y `until` (excluido); los que vencen antes, primero. */
  dueSoon(from: Date, until: Date, limit: number): Promise<{ ticketId: string; code: string }[]>;
  /** Guarda que ya se avisó; false si ya estaba avisado o el ticket se resolvió (un aviso por ticket). */
  markWarned(ticketId: string, at: Date, tx: Transaction): Promise<boolean>;
}
