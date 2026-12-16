import { z } from 'zod';

export const newTicketSchema = z
  .strictObject({
    tipo: z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro', 'solicitud_categoria']),
    idReserva: z.uuid().optional(),
    descripcion: z.string().trim().min(1).max(4000),
  })
  .meta({ id: 'NuevoTicket' });

export const newMessageSchema = z
  .strictObject({
    contenido: z.string().trim().min(1).max(4000),
  })
  .meta({ id: 'NuevoMensajeTicket' });

/** Consulta de tickets de la empresa (BE-010): estado y búsqueda por código o nombre del tipo, además de la paginación. */
export const companyTicketsQuerySchema = z
  .strictObject({
    estado: z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']).optional(),
    q: z.string().trim().min(1).max(100).optional().describe('Código del ticket o nombre del tipo (texto literal, sin mayúsculas ni tildes)'),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaTicketsEmpresa' });

export const ticketsQuerySchema = z
  .strictObject({
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaTickets' });

const iso = z.string().describe('Fecha ISO 8601');

export const ticketSummarySchema = z.object({
  idTicket: z.uuid(),
  codigo: z.string(),
  tipo: z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro', 'solicitud_categoria']),
  prioridad: z.enum(['alta', 'media', 'baja']),
  estado: z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']),
  idReserva: z.uuid().nullable(),
  slaVencimiento: z.string().nullable(),
  fechaCreacion: iso,
  fechaActualizacion: iso,
}).meta({ id: 'TicketResumen' });

export const ticketMessageSchema = z.object({
  idMensaje: z.uuid(),
  autor: z.enum(['hogar', 'empresa', 'soporte']),
  contenido: z.string(),
  fecha: iso,
}).meta({ id: 'MensajeTicket' });

export const ticketSchema = z.object({
  idTicket: z.uuid(),
  codigo: z.string(),
  tipo: z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro', 'solicitud_categoria']),
  prioridad: z.enum(['alta', 'media', 'baja']),
  estado: z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']),
  idReserva: z.uuid().nullable(),
  slaVencimiento: z.string().nullable(),
  fechaCreacion: iso,
  fechaActualizacion: iso,
  resolucion: z.string().nullable(),
  fechaResolucion: iso.nullable(),
  mensajes: z.array(ticketMessageSchema),
}).meta({ id: 'Ticket' });

export const ticketsPageSchema = z.object({
  elementos: z.array(ticketSummarySchema),
  pagina: z.number().int(),
  limite: z.number().int(),
  total: z.number().int(),
}).meta({ id: 'PaginaTickets' });