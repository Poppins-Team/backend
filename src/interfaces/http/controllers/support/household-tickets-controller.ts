import type { RequestHandler } from 'express';
import type { CompanyTicketService, HouseholdTicketService } from '../../../../application/support/contract.js';
import { getActor } from '../../request-context.js';
import { resourceId } from '../../params.js';
import { companyTicketsQuerySchema, ticketsQuerySchema, newMessageSchema, newTicketSchema } from '../../schemas/support/tickets.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

interface TicketResponse {
  idTicket: string;
  codigo: string;
  tipo: string;
  prioridad: string;
  estado: string;
  idReserva: string | null;
  slaVencimiento: string | null;
  fechaCreacion: string;
  fechaActualizacion: string;
  resolucion: string | null;
  fechaResolucion: string | null;
  mensajes: Array<{
    idMensaje: string;
    autor: 'hogar' | 'empresa' | 'soporte';
    contenido: string;
    fecha: string;
  }>;
}

interface TicketSummaryResponse {
  idTicket: string;
  codigo: string;
  tipo: string;
  prioridad: string;
  estado: string;
  idReserva: string | null;
  slaVencimiento: string | null;
  fechaCreacion: string;
  fechaActualizacion: string;
}

interface PageTicketsResponse {
  elementos: TicketSummaryResponse[];
  pagina: number;
  limite: number;
  total: number;
}

function toTicketResponse(ticket: Awaited<ReturnType<HouseholdTicketService['get']>>): TicketResponse {
  return {
    idTicket: ticket.ticketId,
    codigo: ticket.code,
    tipo: ticket.type,
    prioridad: ticket.priority,
    estado: ticket.state,
    idReserva: ticket.bookingId,
    slaVencimiento: ticket.slaDue?.toISOString() ?? null,
    fechaCreacion: ticket.createdAt.toISOString(),
    fechaActualizacion: ticket.updatedAt.toISOString(),
    resolucion: ticket.resolution,
    fechaResolucion: ticket.resolvedAt?.toISOString() ?? null,
    mensajes: ticket.messages.map((m) => ({
      idMensaje: m.messageId,
      autor: m.author,
      contenido: m.content,
      fecha: m.createdAt.toISOString(),
    })),
  };
}

function toSummaryResponse(summary: Awaited<ReturnType<HouseholdTicketService['list']>>['items'][0]): TicketSummaryResponse {
  return {
    idTicket: summary.ticketId,
    codigo: summary.code,
    tipo: summary.type,
    prioridad: summary.priority,
    estado: summary.state,
    idReserva: summary.bookingId,
    slaVencimiento: summary.slaDue?.toISOString() ?? null,
    fechaCreacion: summary.createdAt.toISOString(),
    fechaActualizacion: summary.updatedAt.toISOString(),
  };
}

export function openTicketController(service: HouseholdTicketService): RequestHandler {
  return async (req, res) => {
    const body = parseBody(newTicketSchema, req);
    const actor = getActor(res);

    const detail = await service.open(actor, {
      type: body.tipo,
      bookingId: body.idReserva,
      description: body.descripcion,
    });

    res.status(201).json(toTicketResponse(detail));
  };
}

export function listTicketsController(service: HouseholdTicketService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(ticketsQuerySchema, req);
    const actor = getActor(res);

    const page = await service.list(actor, {
      ...(q.pagina !== undefined ? { page: q.pagina } : {}),
      ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });

    const response: PageTicketsResponse = {
      elementos: page.items.map(toSummaryResponse),
      pagina: page.page,
      limite: page.limit,
      total: page.total,
    };

    res.json(response);
  };
}

/** `GET /empresa/tickets`: igual que la del hogar, más `estado` y `q` (BE-010). */
export function listCompanyTicketsController(service: CompanyTicketService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(companyTicketsQuerySchema, req);
    const page = await service.list(getActor(res), {
      ...(q.estado !== undefined ? { state: q.estado } : {}),
      ...(q.q !== undefined ? { query: q.q } : {}),
      ...(q.pagina !== undefined ? { page: q.pagina } : {}),
      ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    const response: PageTicketsResponse = { elementos: page.items.map(toSummaryResponse), pagina: page.page, limite: page.limit, total: page.total };
    res.json(response);
  };
}

export function getTicketController(service: HouseholdTicketService): RequestHandler {
  return async (req, res) => {
    const actor = getActor(res);
    const ticketId = resourceId(req);

    const ticket = await service.get(actor, ticketId);
    res.json(toTicketResponse(ticket));
  };
}

export function addTicketMessageController(service: HouseholdTicketService): RequestHandler {
  return async (req, res) => {
    const body = parseBody(newMessageSchema, req);
    const actor = getActor(res);
    const ticketId = resourceId(req);

    const message = await service.addMessage(actor, ticketId, body.contenido);

    res.status(201).json({
      idMensaje: message.messageId,
      autor: message.author,
      contenido: message.content,
      fecha: message.createdAt.toISOString(),
    });
  };
}