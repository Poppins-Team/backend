import { z } from 'zod';

export const esquemaNuevoTicket = z
  .strictObject({
    tipo: z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro']),
    idReserva: z.uuid().optional(),
    descripcion: z.string().trim().min(1).max(4000),
  })
  .meta({ id: 'NuevoTicket' });

export const esquemaNuevoMensaje = z
  .strictObject({
    contenido: z.string().trim().min(1).max(4000),
  })
  .meta({ id: 'NuevoMensajeTicket' });

export const esquemaConsultaTickets = z
  .strictObject({
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaTickets' });

const iso = z.string().describe('Fecha ISO 8601');

export const esquemaTicketResumen = z.object({
  idTicket: z.uuid(),
  codigo: z.string(),
  tipo: z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro']),
  prioridad: z.enum(['alta', 'media', 'baja']),
  estado: z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']),
  idReserva: z.uuid().nullable(),
  slaVencimiento: z.string().nullable(),
  fechaCreacion: iso,
  fechaActualizacion: iso,
}).meta({ id: 'TicketResumen' });

export const esquemaMensajeTicket = z.object({
  idMensaje: z.uuid(),
  autor: z.enum(['hogar', 'empresa', 'soporte']),
  contenido: z.string(),
  fecha: iso,
}).meta({ id: 'MensajeTicket' });

export const esquemaTicket = z.object({
  idTicket: z.uuid(),
  codigo: z.string(),
  tipo: z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro']),
  prioridad: z.enum(['alta', 'media', 'baja']),
  estado: z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']),
  idReserva: z.uuid().nullable(),
  slaVencimiento: z.string().nullable(),
  fechaCreacion: iso,
  fechaActualizacion: iso,
  resolucion: z.string().nullable(),
  fechaResolucion: iso.nullable(),
  mensajes: z.array(esquemaMensajeTicket),
}).meta({ id: 'Ticket' });

export const esquemaPaginaTickets = z.object({
  elementos: z.array(esquemaTicketResumen),
  pagina: z.number().int(),
  limite: z.number().int(),
  total: z.number().int(),
}).meta({ id: 'PaginaTickets' });