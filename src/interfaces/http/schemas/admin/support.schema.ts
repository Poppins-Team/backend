import { z } from 'zod';
import { INCIDENT_STATES, INCIDENT_TYPES } from '../../../../application/support/contract.js';
import { ticketMessageSchema } from '../support/tickets.schema.js';
import { adminReasonSchema } from './admin-reason.schema.js';
import { dateRange, sortDirection } from './list-filters.js';

/** Soporte, disputas, moderación e incidencias (CP6.4). El texto de los usuarios vuelve tal cual, como texto JSON (RS-10). */
const iso = z.string().describe('Fecha ISO 8601');
const ticketStates = z.enum(['abierto', 'en_proceso', 'respondido', 'resuelto']);
const priorities = z.enum(['alta', 'media', 'baja']);
const ticketTypes = z.enum(['problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro', 'solicitud_categoria']);
const moderation = z.enum(['visible', 'reportada', 'oculta']);
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

export const adminTicketsQuerySchema = z
  .strictObject({
    estado: ticketStates.optional(), prioridad: priorities.optional(),
    sla: z.enum(['vencido', 'por_vencer']).optional().describe('por_vencer: vence en las próximas 4 horas'),
    idEmpresa: z.uuid().optional().describe('Tickets de esa empresa: los que abrieron sus responsables y los de sus reservas'), tipo: ticketTypes.optional(),
    abiertoPor: z.enum(['hogar', 'empresa']).optional(), codigo: z.string().trim().min(3).max(50).optional().describe('Código del ticket (exacto, sin importar mayúsculas)'),
    idAdministrador: z.uuid().optional().describe('El administrador asignado'), ...dateRange,
    orden: z.enum(['fechaCreacion', 'slaVencimiento', 'prioridad']).optional(), direccion: sortDirection.optional(), ...page,
  })
  .meta({ id: 'ConsultaTicketsAdmin' });

export const assignTicketSchema = z
  .strictObject({ idAdministrador: z.uuid().optional().describe('Sin él, el ticket se asigna a quien llama') })
  .meta({ id: 'AsignarTicket' });

export const resolveTicketSchema = z.strictObject({ resolucion: z.string().trim().min(3).max(4000) }).meta({ id: 'ResolverTicket' });
/**
 * BACKEND-3 G6 (§3.4): cancelar es una escritura del administrador con `motivo` de 5 a 500 caracteres; el middleware lo
 * valida y lo quita, y el controlador solo comprueba que no venga nada más.
 */
export const adminCancelBookingSchema = z.strictObject({ motivo: adminReasonSchema }).meta({ id: 'CancelarReservaAdmin' });
export const adminCancelBookingInputSchema = z.strictObject({});
export const adminReviewsQuerySchema = z
  .strictObject({
    estadoModeracion: moderation.optional(), idEmpresa: z.uuid().optional(), calificacion: z.coerce.number().int().min(1).max(5).optional(), ...dateRange,
    orden: z.enum(['fechaCreacion', 'calificacion']).optional(), direccion: sortDirection.optional(), ...page,
  })
  .meta({ id: 'ConsultaResenasAdmin' });
/** BACKEND-3 G7: moderar lleva `motivo` obligatorio (el middleware lo valida y lo quita antes del controlador). */
export const moderateReviewSchema = z.strictObject({ estado: z.enum(['visible', 'oculta']) });
export const moderateReviewBodySchema = moderateReviewSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'ModerarResena' });
export const adminIncidentsQuerySchema = z
  .strictObject({
    estado: z.enum(INCIDENT_STATES).optional(), idEmpresa: z.uuid().optional(), tipo: z.enum(INCIDENT_TYPES).optional(), ...dateRange,
    orden: z.enum(['fechaCreacion']).optional(), direccion: sortDirection.optional(), ...page,
  })
  .meta({ id: 'ConsultaIncidenciasAdmin' });
export const incidentStatusSchema = z.strictObject({ estado: z.enum(INCIDENT_STATES) }).meta({ id: 'EstadoIncidencia' });

/**
 * BACKEND-3 G7: ticket a nombre de un hogar (`idUsuario`) o de un responsable (`idResponsable`), uno solo. El asunto no
 * tiene columna: abre el primer mensaje, separado del texto por una línea en blanco.
 */
const newAdminTicketShape = {
  idUsuario: z.uuid().optional().describe('El hogar a cuyo nombre se abre'),
  idResponsable: z.uuid().optional().describe('El responsable de empresa a cuyo nombre se abre'),
  idReserva: z.uuid().optional().describe('Debe ser del hogar o de la empresa del responsable'),
  tipo: ticketTypes, prioridad: priorities.describe('La elige el administrador; el SLA sale de sus horas'),
  asunto: z.string().trim().min(3).max(150), mensaje: z.string().trim().min(1).max(4000),
};
const oneOwner = (b: { idUsuario?: string | undefined; idResponsable?: string | undefined }) => (b.idUsuario === undefined) !== (b.idResponsable === undefined);
const oneOwnerMessage = { message: 'Indique idUsuario o idResponsable, uno solo', path: ['idUsuario'] };
export const newAdminTicketSchema = z.strictObject(newAdminTicketShape).refine(oneOwner, oneOwnerMessage);
export const newAdminTicketBodySchema = z.strictObject({ ...newAdminTicketShape, motivo: adminReasonSchema })
  .refine(oneOwner, oneOwnerMessage).meta({ id: 'NuevoTicketAdmin' });

/** BACKEND-3 G7: reabrir solo lleva el motivo. */
export const reopenTicketSchema = z.strictObject({});

/** BACKEND-3 G7: tipo y prioridad (al menos uno); el SLA se recalcula. */
const ticketChangeShape = { tipo: ticketTypes.optional(), prioridad: priorities.optional() };
const someTicketChange = (b: { tipo?: unknown; prioridad?: unknown }) => b.tipo !== undefined || b.prioridad !== undefined;
export const ticketChangeSchema = z.strictObject(ticketChangeShape).refine(someTicketChange, { message: 'Indique tipo o prioridad' });
export const ticketChangeBodySchema = z.strictObject({ ...ticketChangeShape, motivo: adminReasonSchema })
  .refine(someTicketChange, { message: 'Indique tipo o prioridad' }).meta({ id: 'CambioTicketAdmin' });

/** BACKEND-3 G7: incidencia a nombre del personal asignado a la reserva (las mismas reglas que el personal). */
export const newAdminIncidentSchema = z.strictObject({
  idReserva: z.uuid(), tipo: z.enum(INCIDENT_TYPES), descripcion: z.string().trim().min(3).max(1000),
});
export const newAdminIncidentBodySchema = newAdminIncidentSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'NuevaIncidenciaAdmin' });

const ticketSummary = {
  idTicket: z.uuid(), codigo: z.string(), tipo: ticketTypes, prioridad: priorities, estado: ticketStates, idReserva: z.uuid().nullable(),
  slaVencimiento: iso.nullable(), fechaCreacion: iso, fechaActualizacion: iso,
  abiertoPor: z.enum(['hogar', 'empresa']), idAdministradorAsignado: z.uuid().nullable(),
  empresa: z.strictObject({ idEmpresa: z.uuid(), nombreComercial: z.string() }).nullable(),
};

export const adminTicketsPageSchema = z
  .object({ elementos: z.array(z.object(ticketSummary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaTicketsAdmin' });

export const adminTicketSchema = z
  .object({
    ...ticketSummary,
    idUsuario: z.uuid().nullable(), idResponsable: z.uuid().nullable(),
    resolucion: z.string().nullable(), fechaResolucion: iso.nullable(), mensajes: z.array(ticketMessageSchema),
  })
  .meta({ id: 'TicketAdmin' });

export const adminCancelledBookingSchema = z
  .object({ idReserva: z.uuid(), estado: z.literal('cancelada'), reembolsoCentavos: z.number().int() })
  .meta({ id: 'ReservaCanceladaAdmin' });

const review = z.object({
  idResena: z.uuid(), idReserva: z.uuid(), idEmpresa: z.uuid(), empresa: z.string(), calificacion: z.number().int(),
  comentario: z.string().nullable().describe('Tal cual lo escribió el hogar (texto, nunca HTML interpretado)'),
  etiquetas: z.array(z.string()), estadoModeracion: moderation, fechaCreacion: iso,
  motivoReporte: z.string().optional().describe('Por qué la empresa reportó la reseña (M-017)'), fechaReporte: iso.optional(),
});
export const adminReviewSchema = review.meta({ id: 'ResenaAdmin' });
export const adminReviewsPageSchema = z
  .object({
    elementos: z.array(review), pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
    resumen: z.object({ promedio: z.number().nullable(), total: z.int() }),
  })
  .meta({ id: 'PaginaResenasAdmin' });

const incident = z.object({
  idIncidencia: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), tipo: z.enum(INCIDENT_TYPES), descripcion: z.string().nullable(),
  estado: z.enum(INCIDENT_STATES), fechaCreacion: iso, fechaResolucion: iso.nullable(),
  personal: z.object({ idPersonal: z.uuid(), nombre: z.string() }), empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string() }),
});
export const adminIncidentSchema = incident.meta({ id: 'IncidenciaAdmin' });
export const adminIncidentsPageSchema = z
  .object({ elementos: z.array(incident), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaIncidenciasAdmin' });
