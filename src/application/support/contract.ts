import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type {
  AdminTicketDetail, AdminTicketFilter, AdminTicketSummary, TicketAuthor, TicketDetail, TicketMessage, TicketSummary, TicketType,
} from '../../domain/support/repositories/tickets.js';
import type { AdminIncident, AdminIncidentFilter, IncidentState } from '../../domain/support/repositories/incidents.js';
export type { TicketAuthor, TicketDetail, TicketMessage, TicketSummary, TicketType };

/** BACKEND-3 G6 (D-2, D-3): quién abrió un ticket y de qué reserva es; null si no existe. */
export type TicketAuthorLookup = (ticketId: string, tx?: Transaction) => Promise<TicketAuthor | null>;

export interface OpenTicketInput {
  /** Exactamente uno de los dos: el hogar o el responsable que lo abre. */
  householdId?: string;
  managerId?: string;
  bookingId?: string;
  type: TicketType;
  firstMessage: string;
}

/** Contrato del módulo support: abre un ticket; la prioridad y el SLA lo fija el servidor (D-38). */
export type OpenTicket = (input: OpenTicketInput, tx: Transaction) => Promise<{ ticketId: string; code: string }>;

/**
 * Tickets de la empresa (CP4.5): los que abrieron sus responsables y los de sus reservas (§6.5). Lo de otra empresa
 * es 404 (RS-07).
 */
export interface CompanyTicketService {
  open(actor: ActorContext, input: { type: TicketType; bookingId?: string; description: string }): Promise<TicketDetail>;
  list(actor: ActorContext, page: { page?: number; limit?: number }): Promise<{ items: TicketSummary[]; total: number; page: number; limit: number }>;
  get(actor: ActorContext, ticketId: string): Promise<TicketDetail>;
  addMessage(actor: ActorContext, ticketId: string, content: string): Promise<TicketMessage>;
}

/**
 * Contrato de support para las acciones en campo (CP5.1): registrar y leer las incidencias del personal dentro de la
 * transacción de bookings, que es quien conoce el estado de la reserva.
 */
export type { Incident, IncidentState, IncidentType, Incidents as StaffIncidentRecords } from '../../domain/support/repositories/incidents.js';
export { INCIDENT_STATES, INCIDENT_TYPES } from '../../domain/support/repositories/incidents.js';

/** Tickets del hogar (CP3.5, RF-13). La prioridad y el SLA los fija el servidor (D-38). */
export interface HouseholdTicketService {
  open(actor: { profileId: string }, input: { type: TicketType; bookingId?: string; description: string }): Promise<TicketDetail>;
  list(actor: { profileId: string }, page: { page?: number; limit?: number }): Promise<{ items: TicketSummary[]; total: number; page: number; limit: number }>;
  get(actor: { profileId: string }, ticketId: string): Promise<TicketDetail>;
  addMessage(actor: { profileId: string }, ticketId: string, content: string): Promise<TicketMessage>;
}
export type { AdminTicketDetail, AdminTicketSummary, TicketPriority, TicketState } from '../../domain/support/repositories/tickets.js';
export type { AdminIncident } from '../../domain/support/repositories/incidents.js';

/** Horas antes del vencimiento en que un ticket se considera "por vencer" (CP6.4) y en que se avisa (DEC-07). */
export const SLA_WARNING_HOURS = 4;

/** Tarea del worker (DEC-07): avisa una sola vez por ticket que está por vencer. */
export interface SlaNotices {
  run(): Promise<{ notified: number }>;
}

/** DEC-07: recalcula el vencimiento de los tickets no resueltos cuando cambian las horas de SLA de una prioridad. */
export type { TicketSla } from '../../domain/support/repositories/tickets.js';

/**
 * Soporte para la administración (CP6.4, RF-13): tickets e incidencias. Cada acción queda en la bitácora; responder
 * encola `ticket_respondido` para quien abrió el ticket (§7.3).
 */
export interface AdminSupportService {
  listTickets(actor: ActorContext, q: AdminTicketFilter & { page?: number; limit?: number }): Promise<{ items: AdminTicketSummary[]; page: number; limit: number; total: number }>;
  getTicket(actor: ActorContext, ticketId: string): Promise<AdminTicketDetail>;
  /** Asigna el ticket (a sí mismo si no se indica otro administrador) y lo pasa a `en_proceso`. */
  assignTicket(actor: ActorContext, ticketId: string, adminId?: string): Promise<AdminTicketDetail>;
  replyTicket(actor: ActorContext, ticketId: string, content: string): Promise<TicketMessage>;
  resolveTicket(actor: ActorContext, ticketId: string, resolution: string): Promise<AdminTicketDetail>;
  listIncidents(actor: ActorContext, q: AdminIncidentFilter & { page?: number; limit?: number }): Promise<{ items: AdminIncident[]; page: number; limit: number; total: number }>;
  setIncidentState(actor: ActorContext, incidentId: string, state: IncidentState): Promise<AdminIncident>;
}
