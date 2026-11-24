import { z } from 'zod';
import { INCIDENT_STATES, INCIDENT_TYPES } from '../../../../application/support/contract.js';
import { esquemaMensajeTicket } from '../support/tickets.schema.js';

/** Soporte, disputas, moderación e incidencias (CP6.4). El texto de los usuarios vuelve tal cual, como texto JSON (RS-10). */
const iso = z.string().describe('Fecha ISO 8601');
const ticketStates = z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']);
const priorities = z.enum(['alta', 'media', 'baja']);
const ticketTypes = z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro']);
const moderation = z.enum(['visible', 'reportada', 'oculta']);
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

export const esquemaConsultaTicketsAdmin = z
  .strictObject({
    estado: ticketStates.optional(), prioridad: priorities.optional(),
    sla: z.enum(['vencido', 'por_vencer']).optional().describe('por_vencer: vence en las próximas 4 horas'), ...page,
  })
  .meta({ id: 'ConsultaTicketsAdmin' });

export const esquemaAsignarTicket = z
  .strictObject({ idAdministrador: z.uuid().optional().describe('Sin él, el ticket se asigna a quien llama') })
  .meta({ id: 'AsignarTicket' });

export const esquemaResolverTicket = z.strictObject({ resolucion: z.string().trim().min(3).max(4000) }).meta({ id: 'ResolverTicket' });
export const esquemaCancelarReservaAdmin = z.strictObject({ motivo: z.string().trim().min(3).max(500) }).meta({ id: 'CancelarReservaAdmin' });
export const esquemaConsultaResenasAdmin = z.strictObject({ estadoModeracion: moderation.optional(), ...page }).meta({ id: 'ConsultaResenasAdmin' });
export const esquemaModerarResena = z.strictObject({ estado: z.enum(['visible', 'oculta']) }).meta({ id: 'ModerarResena' });
export const esquemaConsultaIncidenciasAdmin = z.strictObject({ estado: z.enum(INCIDENT_STATES).optional(), ...page }).meta({ id: 'ConsultaIncidenciasAdmin' });
export const esquemaEstadoIncidencia = z.strictObject({ estado: z.enum(INCIDENT_STATES) }).meta({ id: 'EstadoIncidencia' });

const ticketSummary = {
  idTicket: z.uuid(), codigo: z.string(), tipo: ticketTypes, prioridad: priorities, estado: ticketStates, idReserva: z.uuid().nullable(),
  slaVencimiento: iso.nullable(), fechaCreacion: iso, fechaActualizacion: iso,
  abiertoPor: z.enum(['hogar', 'empresa']), idAdministradorAsignado: z.uuid().nullable(),
};

export const esquemaPaginaTicketsAdmin = z
  .object({ elementos: z.array(z.object(ticketSummary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaTicketsAdmin' });

export const esquemaTicketAdmin = z
  .object({
    ...ticketSummary,
    idUsuario: z.uuid().nullable(), idResponsable: z.uuid().nullable(),
    resolucion: z.string().nullable(), fechaResolucion: iso.nullable(), mensajes: z.array(esquemaMensajeTicket),
  })
  .meta({ id: 'TicketAdmin' });

export const esquemaReservaCanceladaAdmin = z
  .object({ idReserva: z.uuid(), estado: z.literal('cancelada'), reembolsoCentavos: z.number().int() })
  .meta({ id: 'ReservaCanceladaAdmin' });

const review = z.object({
  idResena: z.uuid(), idReserva: z.uuid(), idEmpresa: z.uuid(), empresa: z.string(), calificacion: z.number().int(),
  comentario: z.string().nullable().describe('Tal cual lo escribió el hogar (texto, nunca HTML interpretado)'),
  etiquetas: z.array(z.string()), estadoModeracion: moderation, fechaCreacion: iso,
});
export const esquemaResenaAdmin = review.meta({ id: 'ResenaAdmin' });
export const esquemaPaginaResenasAdmin = z
  .object({ elementos: z.array(review), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaResenasAdmin' });

const incident = z.object({
  idIncidencia: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), tipo: z.enum(INCIDENT_TYPES), descripcion: z.string().nullable(),
  estado: z.enum(INCIDENT_STATES), fechaCreacion: iso, fechaResolucion: iso.nullable(),
  personal: z.object({ idPersonal: z.uuid(), nombre: z.string() }), empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string() }),
});
export const esquemaIncidenciaAdmin = incident.meta({ id: 'IncidenciaAdmin' });
export const esquemaPaginaIncidenciasAdmin = z
  .object({ elementos: z.array(incident), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaIncidenciasAdmin' });
