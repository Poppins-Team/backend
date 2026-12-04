import { z } from 'zod';

/** Consulta de reservas del administrador (CO-4). Nunca trae el token de la pasarela ni datos de tarjeta (RS-15). */
const iso = z.string().describe('Fecha ISO 8601');
const states = z.enum(['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada']);

export const adminBookingsQuerySchema = z
  .strictObject({
    estado: states.optional(), idEmpresa: z.uuid().optional(), desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(),
    codigo: z.string().trim().min(3).max(50).optional().describe('Código de la reserva (exacto, sin importar mayúsculas)'),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaReservasAdmin' });

const summary = {
  idReserva: z.uuid(), codigo: z.string(), estado: states, fechaHora: iso, fechaCreacion: iso, idEmpresa: z.uuid(), empresa: z.string(),
  categoria: z.string(), sector: z.string(), totalCentavos: z.number().int(),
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
