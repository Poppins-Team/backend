import { z } from 'zod';

/**
 * Agendar (CP3.3). Cuerpo estricto: cualquier monto que mande el cliente (`precio`, `total`…) es un campo no previsto
 * → 400 (RN-07, RS-08). Los precios los calcula el servidor.
 */
export const newBookingSchema = z
  .strictObject({
    idEmpresa: z.uuid(),
    idCategoria: z.uuid(),
    idCupo: z.uuid(),
    idDireccion: z.uuid(),
    adicionales: z.array(z.uuid()).max(20).refine((a) => new Set(a).size === a.length, { message: 'Adicional repetido' }).default([]),
    cantidadHabitaciones: z.number().int().min(1).max(50).optional(),
    notas: z.string().trim().max(1000).optional(),
  })
  .meta({ id: 'NuevaReserva' });

const states = z.enum(['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada']);

export const bookingsQuerySchema = z
  .strictObject({
    estado: states.optional(),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaReservas' });

/** RN-09: la cabecera `Idempotency-Key` es obligatoria al agendar. */
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,100}$/;

const iso = z.string().describe('Fecha ISO 8601');

const summary = {
  idReserva: z.uuid(), codigo: z.string(), estado: states,
  empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string() }),
  categoria: z.object({ idCategoria: z.uuid(), nombre: z.string() }),
  fechaHora: iso, totalCentavos: z.number().int(), fechaCreacion: iso,
};

export const bookingSchema = z
  .object({
    ...summary,
    idCupo: z.uuid(),
    direccion: z.object({ alias: z.string().nullable(), calle: z.string(), sector: z.string(), ciudad: z.string(), latitud: z.number().nullable(), longitud: z.number().nullable() }),
    cantidadHabitaciones: z.number().int().nullable(),
    notas: z.string().nullable(),
    desglose: z.object({
      precioCategoriaCentavos: z.number().int(),
      adicionales: z.array(z.object({ idServicioAdicional: z.uuid(), nombre: z.string(), precioCentavos: z.number().int() })),
      subtotalAdicionalesCentavos: z.number().int(), subtotalCentavos: z.number().int(), itbisCentavos: z.number().int(), totalCentavos: z.number().int(),
    }),
    venceEn: iso.nullable().describe('D-35: fin de la retención de 25 minutos para pagar (solo si está agendada)'),
    motivoCancelacion: z.string().nullable(),
  })
  .meta({ id: 'Reserva' });

export const bookingsPageSchema = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaReservas' });
