import { z } from 'zod';
import { newBookingSchema } from '../bookings/bookings.schema.js';
import { adminReasonSchema } from './admin-reason.schema.js';
import { booleanFlag, pagination, sortDirection } from './list-filters.js';

/** Consulta de reservas del administrador (CO-4). Nunca trae el token de la pasarela ni datos de tarjeta (RS-15). */
const iso = z.string().describe('Fecha ISO 8601');
const states = z.enum(['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada']);

export const adminBookingsQuerySchema = z
  .strictObject({
    estado: states.optional(), idEmpresa: z.uuid().optional(), desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(),
    codigo: z.string().trim().min(3).max(50).optional().describe('Código de la reserva (exacto, sin importar mayúsculas)'),
    idCategoria: z.uuid().optional(), idPersonal: z.uuid().optional(), idUsuario: z.uuid().optional().describe('El hogar que reservó'),
    requiereRevision: booleanFlag.optional().describe('true: solo las marcadas para revisión (atrasadas); false: solo las que no'),
    orden: z.enum(['fechaHora', 'fechaCreacion', 'total']).optional(), direccion: sortDirection.optional(), ...pagination,
  })
  .meta({ id: 'ConsultaReservasAdmin' });

const summary = {
  idReserva: z.uuid(), codigo: z.string(), estado: states, fechaHora: iso, fechaCreacion: iso, idEmpresa: z.uuid(), empresa: z.string(),
  categoria: z.string(), sector: z.string(), totalCentavos: z.number().int(),
  requiereRevision: z.boolean().optional().describe('DEC-06: marcada por estar atrasada; el estado no cambia'),
  motivoRevision: z.string().nullable().optional().describe('sin_personal_24h, sin_recepcion_12h, sin_salida_30min, excede_duracion o personal_forzado'),
};

export const adminBookingsPageSchema = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaReservasAdmin' });

export const adminBookingSchema = z
  .object({
    ...summary,
    idHogar: z.uuid(),
    direccion: z.object({ alias: z.string().nullable(), calle: z.string().nullable(), sector: z.string(), ciudad: z.string().nullable(), latitud: z.number().nullable(), longitud: z.number().nullable() })
      .describe('La calle y la ciudad solo para superadmin, operaciones y soporte (RS-18); finanzas ve el sector'),
    cantidadHabitaciones: z.number().int().nullable(), notas: z.string().nullable(), motivoCancelacion: z.string().nullable(),
    desglose: z.object({
      precioCategoriaCentavos: z.number().int(),
      adicionales: z.array(z.object({ nombre: z.string(), precioCentavos: z.number().int() })),
      subtotalCentavos: z.number().int(), itbisCentavos: z.number().int(), totalCentavos: z.number().int(),
    }),
    pago: z.object({
      estado: z.enum(['pendiente', 'aprobado', 'rechazado', 'reembolsado']), metodoPago: z.enum(['tarjeta_credito', 'tarjeta_debito', 'transferencia']),
      montoCobradoCentavos: z.number().int(), comisionCentavos: z.number().int(), netoCentavos: z.number().int(), montoReembolsadoCentavos: z.number().int(),
      estadoLiquidacion: z.enum(['por_liquidar', 'liquidada']), referencia: z.string().nullable(), fechaTransaccion: iso.nullable(),
      intentos: z.array(z.object({ referencia: z.string(), resultado: z.string(), motivo: z.string().nullable(), fecha: iso })),
    }).nullable(),
    personal: z.object({
      idPersonal: z.uuid(), nombres: z.string(), apellidos: z.string(), fechaAsignacion: iso.nullable(), fechaConfirmacionRecepcion: iso.nullable(),
    }).nullable(),
    horaLlegada: iso.nullable(), horaInicio: iso.nullable(), horaFin: iso.nullable(),
    hitos: z.array(z.object({ evento: z.string(), etaMinutos: z.number().int().nullable(), fecha: iso })),
    incidencias: z.array(z.object({ idIncidencia: z.uuid(), tipo: z.string(), estado: z.string(), fechaCreacion: iso })),
    tickets: z.array(z.object({ idTicket: z.uuid(), codigo: z.string(), tipo: z.string(), prioridad: z.string(), estado: z.string(), fechaCreacion: iso })),
  })
  .meta({ id: 'ReservaAdmin' });

// ---------------------------------------------------------------- BACKEND-3 G6: gestión de reservas

/**
 * D-2: el mismo cuerpo del hogar sin la empresa (sale del cupo), con el hogar, el método guardado que se cobra y el ticket
 * de la solicitud. El controlador valida sin `motivo` (lo quitó el middleware); OpenAPI documenta el cuerpo con él.
 */
export const newAdminBookingSchema = newBookingSchema.omit({ idEmpresa: true }).safeExtend({
  idUsuario: z.uuid().describe('El hogar a cuyo nombre se agenda'),
  idMetodoPago: z.uuid().describe('Un método de pago que el hogar ya guardó; sin ninguno no se puede crear (D-2)'),
  idTicket: z.uuid().describe('El ticket de la solicitud del cliente, abierto por ese hogar (D-2)'),
});
export const newAdminBookingBodySchema = newAdminBookingSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'NuevaReservaAdmin' });

export const createdAdminBookingSchema = adminBookingSchema
  .safeExtend({
    sesionPago: z.object({
      referencia: z.string(), urlPago: z.string(), expira: iso,
    }).describe('El cobro abierto con el método guardado. La reserva se confirma con la notificación firmada de la pasarela, como la del hogar'),
  })
  .meta({ id: 'ReservaAdminCreada' });

export const assignStaffAdminSchema = z.strictObject({ idPersonal: z.uuid() });
export const assignStaffAdminBodySchema = assignStaffAdminSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'AsignarPersonalAdmin' });

export const suggestedStaffAdminSchema = z
  .object({ elementos: z.array(z.object({ idPersonal: z.uuid(), nombres: z.string(), apellidos: z.string() })) })
  .meta({ id: 'PersonalSugeridoAdmin' });

export const rescheduleAdminSchema = z.strictObject({
  idCupo: z.uuid().describe('Cupo nuevo de la misma empresa, futuro y con lugar'),
  idTicket: z.uuid().describe('Ticket de la solicitud, abierto por el hogar o por la empresa de esta reserva (D-3)'),
});
export const rescheduleAdminBodySchema = rescheduleAdminSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'ReprogramarReservaAdmin' });

export const rescheduledAdminBookingSchema = adminBookingSchema
  .safeExtend({ personalRetirado: z.boolean().describe('true: el personal no podía en el horario nuevo y se le quitó la asignación; la empresa asigna de nuevo') })
  .meta({ id: 'ReservaAdminReprogramada' });

export const resolveReviewAdminSchema = z.discriminatedUnion('accion', [
  z.strictObject({ accion: z.literal('completar'), horaFinReal: z.iso.datetime({ offset: true }).describe('Cuándo terminó el servicio (no futura)') }),
  z.strictObject({
    accion: z.literal('cancelar'),
    montoReembolsoCentavos: z.number().int().min(0).describe('Cuánto se reembolsa, de 0 a lo cobrado; lo demás queda retenido para la empresa'),
  }),
]);
export const resolveReviewAdminBodySchema = z.discriminatedUnion('accion', [
  z.strictObject({ accion: z.literal('completar'), horaFinReal: z.iso.datetime({ offset: true }), motivo: adminReasonSchema }),
  z.strictObject({ accion: z.literal('cancelar'), montoReembolsoCentavos: z.number().int().min(0), motivo: adminReasonSchema }),
]).meta({ id: 'ResolverRevisionAdmin' });

export const resolvedReviewAdminSchema = adminBookingSchema
  .safeExtend({ reembolsoCentavos: z.number().int().describe('Lo que se reembolsa (0 al completar)') })
  .meta({ id: 'ReservaAdminRevisada' });

export const bookingChangeAdminSchema = z.strictObject({
  instrucciones: z.string().trim().max(1000).nullable().describe('Instrucciones para el servicio (las notas del hogar); null las borra'),
});
export const bookingChangeAdminBodySchema = bookingChangeAdminSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'CambioReservaAdmin' });
