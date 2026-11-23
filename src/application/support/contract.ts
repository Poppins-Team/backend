import type { Transaccion } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { TicketDetail, TicketMessage, TicketSummary, TicketType } from '../../domain/support/repositories/tickets.js';
export type { TicketDetail, TicketMessage, TicketSummary, TicketType };

export interface OpenTicketInput {
  /** Exactamente uno de los dos: el hogar o el responsable que lo abre. */
  householdId?: string;
  managerId?: string;
  bookingId?: string;
  type: TicketType;
  firstMessage: string;
}

/** Contrato del módulo support: abre un ticket; la prioridad y el SLA lo fija el servidor (D-38). */
export type OpenTicket = (input: OpenTicketInput, tx: Transaccion) => Promise<{ ticketId: string; code: string }>;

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