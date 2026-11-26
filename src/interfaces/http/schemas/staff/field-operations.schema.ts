import { z } from 'zod';
import { MAX_EVIDENCE_PHOTOS } from '../../../../application/bookings/contract.js';
import { INCIDENT_STATES, INCIDENT_TYPES } from '../../../../application/support/contract.js';

/** Asignaciones y operación en campo del personal (CP5.1). Ningún esquema tiene campos de ubicación (RN-13). */
const iso = z.string().describe('Fecha ISO 8601');
const states = z.enum(['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada']);
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

/** Campo de archivo de las fotos de evidencia del cierre (hasta 5 en el mismo campo). */
export const EVIDENCE_FIELD = 'fotos';
export const EVIDENCE_MAX = MAX_EVIDENCE_PHOTOS;

export const esquemaConsultaAsignaciones = z
  .strictObject({ estado: states.exclude(['agendada']).optional(), ...page })
  .meta({ id: 'ConsultaAsignaciones' });

/** Confirmar la recepción y registrar la llegada no llevan datos: un cuerpo con campos es 400. */
export const esquemaAccionCampo = z.strictObject({}).meta({ id: 'AccionCampo' });

export const esquemaIniciarTrayecto = z
  .strictObject({ etaMinutos: z.number().int().min(0).max(600).describe('Minutos estimados de llegada') })
  .meta({ id: 'IniciarTrayecto' });

/** Campos de texto del multipart de cierre (las fotos van en `fotos`). */
export const esquemaCompletar = z
  .strictObject({ notasCierre: z.string().trim().min(1).max(2000).optional() })
  .meta({ id: 'CompletarServicio' });

export const esquemaNuevaIncidencia = z
  .strictObject({ tipo: z.enum(INCIDENT_TYPES), descripcion: z.string().trim().min(3).max(1000) })
  .meta({ id: 'NuevaIncidencia' });

export const esquemaConsultaIncidencias = z
  .strictObject({ estado: z.enum(INCIDENT_STATES).optional(), ...page })
  .meta({ id: 'ConsultaIncidencias' });

const summary = {
  idReserva: z.uuid(), codigo: z.string(), estado: states, inicio: iso, fin: iso, categoria: z.string(), empresa: z.string(), sector: z.string(),
};

export const esquemaPaginaAsignaciones = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaAsignaciones' });

export const esquemaAsignacion = z
  .object({
    ...summary,
    direccion: z.object({
      alias: z.string().nullable(), calle: z.string().nullable(), sector: z.string(), ciudad: z.string().nullable(),
    }).describe('RS-18: la calle y la ciudad mientras la reserva siga viva (no en una cancelada)'),
    cantidadHabitaciones: z.number().int().nullable(),
    indicaciones: z.string().nullable().describe('Notas que dejó el hogar al agendar'),
    adicionales: z.array(z.string()),
    fechaAsignacion: iso.nullable(),
    fechaConfirmacionRecepcion: iso.nullable(),
    horaInicioReal: iso.nullable(),
    horaFinReal: iso.nullable(),
    notasCierre: z.string().nullable(),
    evidencias: z.array(z.string()).describe('URL firmadas de 5 minutos'),
  })
  .meta({ id: 'Asignacion' });

export const esquemaIncidencia = z
  .object({
    idIncidencia: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), tipo: z.enum(INCIDENT_TYPES), descripcion: z.string().nullable(),
    estado: z.enum(INCIDENT_STATES), fechaCreacion: iso, fechaResolucion: iso.nullable(),
  })
  .meta({ id: 'Incidencia' });

export const esquemaPaginaIncidencias = z
  .object({ elementos: z.array(esquemaIncidencia), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaIncidencias' });
