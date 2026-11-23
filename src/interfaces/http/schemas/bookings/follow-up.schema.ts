import { z } from 'zod';

const states = z.enum(['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada']);

/** D-28: el hogar acepta el monto retenido que vio en la vista previa; si cambió, 409 con la nueva. */
export const esquemaCancelar = z
  .strictObject({
    motivo: z.string().trim().min(3).max(500),
    montoRetenidoAceptadoCentavos: z.number().int().min(0),
  })
  .meta({ id: 'CancelarReserva' });

export const esquemaVistaCancelacion = z
  .object({
    estado: states,
    permitida: z.boolean().describe('false si ya empezó o terminó (la vía es el ticket) o si ya está cancelada'),
    porcentaje: z.number(),
    montoCobradoCentavos: z.number().int(),
    montoRetenidoCentavos: z.number().int(),
    montoReembolsoCentavos: z.number().int(),
  })
  .meta({ id: 'VistaCancelacion' });

export const esquemaSeguimiento = z
  .object({
    idReserva: z.uuid(),
    estado: states,
    hitos: z.array(z.object({ evento: z.string(), etaMinutos: z.number().int().nullable(), fecha: z.string() })),
    personal: z.object({ nombres: z.string(), apellidos: z.string(), fotoUrl: z.string().nullable() }).nullable(),
    empresa: z.object({ nombreComercial: z.string(), telefono: z.string() }),
  })
  .meta({ id: 'Seguimiento' });
