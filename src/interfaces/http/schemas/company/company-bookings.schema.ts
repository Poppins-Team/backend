import { z } from 'zod';
import { booleanFlag, dateRange, searchText } from '../admin/list-filters.js';

/** Reservas de la empresa (CP4.4). */
const iso = z.string().describe('Fecha ISO 8601');
const states = z.enum(['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada']);
const staff = z.object({ idPersonal: z.uuid(), nombres: z.string(), apellidos: z.string() });
const reason = z.string().trim().min(3).max(500);

export const companyBookingsQuerySchema = z
  .strictObject({
    estado: states.optional().describe('BE-008: agendada (aún sin pago) es solo de consulta; sin filtro, la lista la incluye'),
    requiereRevision: booleanFlag.optional().describe('true: solo las marcadas para revisión (atrasadas); false: solo las que no'),
    idCategoria: z.uuid().optional(), idPersonal: z.uuid().optional(), ...dateRange,
    q: searchText.optional().describe('Código de la reserva o nombre del cliente (texto literal)'),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
    sinPersonal: booleanFlag.optional().describe('true: solo las reservas sin personal asignado; false: solo las asignadas'),
  })
  .refine((data) => !(data.sinPersonal === 'true' && data.idPersonal), {
    message: 'No se puede combinar sinPersonal=true con idPersonal',
    path: ['sinPersonal'],
  })
  .meta({ id: 'ConsultaReservasEmpresa' });

export const assignSchema = z.strictObject({ idPersonal: z.uuid() }).meta({ id: 'AsignarPersonal' });
export const reassignSchema = z.strictObject({ idPersonal: z.uuid(), motivo: reason }).meta({ id: 'ReasignarPersonal' });
export const cancelCompanySchema = z.strictObject({ motivo: reason }).meta({ id: 'CancelarReservaEmpresa' });

const summary = {
  idReserva: z.uuid(), codigo: z.string(), estado: states, fechaHora: iso, categoria: z.string(), sector: z.string(),
  totalCentavos: z.number().int(), personal: staff.nullable(),
  requiereRevision: z.boolean().optional().describe('DEC-06: marcada por estar atrasada; el estado no cambia'),
  motivoRevision: z.string().nullable().optional().describe('sin_personal_24h, sin_recepcion_12h, sin_salida_30min, excede_duracion o personal_forzado'),
};

export const companyBookingsPageSchema = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaReservasEmpresa' });

export const companyBookingSchema = z
  .object({
    ...summary,
    idCategoria: z.uuid(),
    cupo: z.object({ idCupo: z.uuid(), inicio: iso, fin: iso }),
    direccion: z.object({
      alias: z.string().nullable(), calle: z.string().nullable(), sector: z.string(), ciudad: z.string().nullable(),
      latitud: z.number().nullable(), longitud: z.number().nullable(),
    }).describe('RS-18: la calle, la ciudad y las coordenadas solo desde confirmada'),
    cantidadHabitaciones: z.number().int().nullable(),
    notas: z.string().nullable().describe('BE-008: null mientras la reserva esté agendada'),
    desglose: z.object({
      precioCategoriaCentavos: z.number().int(),
      adicionales: z.array(z.object({ nombre: z.string(), precioCentavos: z.number().int() })),
      subtotalCentavos: z.number().int(), itbisCentavos: z.number().int(), totalCentavos: z.number().int(),
    }),
    pago: z.object({
      estado: z.string(), montoCobradoCentavos: z.number().int(), comisionCentavos: z.number().int(), netoCentavos: z.number().int(),
      reembolsadoCentavos: z.number().int(),
    }).nullable().describe('BE-008: null mientras la reserva esté agendada'),
    fechaAsignacion: iso.nullable(),
    fechaConfirmacionRecepcion: iso.nullable(),
    horaLlegada: iso.nullable().describe('Hora en que el personal registró su llegada'),
    horaInicio: iso.nullable().describe('Hora en que el personal confirmó el inicio de la limpieza'),
    fechaCreacion: iso.describe('Fecha de creación de la reserva'),
    fechaEnCamino: iso.nullable().describe('Fecha del hito en_camino más reciente (si hubo reasignación)'),
    horaFin: iso.nullable().describe('Hora de finalización real del servicio'),
    motivoCancelacion: z.string().nullable(),
    personalSugerido: z.array(staff).describe('Verificado, activo, disponible, con la categoría, horario compatible y libre'),
  })
  .meta({ id: 'ReservaEmpresa' });
