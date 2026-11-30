import { z } from 'zod';

/** Parámetros generales (CO-5, DC-9). Los porcentajes van de 0 a 100 con hasta dos decimales. */
const percent = z.number().min(0).max(100).multipleOf(0.01);
const sla = z.number().positive().max(8_760).multipleOf(0.01);

const slaView = z.object({ alta: sla.nullable(), media: sla.nullable(), baja: sla.nullable() });

export const settingsSchema = z
  .object({
    comisionPorDefecto: percent.describe('Comisión de Poppins (%) cuando la empresa no tiene una propia'),
    itbis: percent.describe('ITBIS (%) que se congela al agendar'),
    penalidadConfirmada: percent.describe('Penalidad (%) al cancelar una reserva confirmada'),
    penalidadEnCamino: percent.describe('Penalidad (%) al cancelar con el personal en camino'),
    toleranciaPuntualidadMinutos: z.number().int().min(0).max(1_440),
    slaHoras: slaView.describe('Horas de SLA por prioridad del ticket; null = sin SLA'),
    fechaActualizacion: z.string().nullable().describe('Último cambio de cualquier parámetro'),
  })
  .meta({ id: 'ParametrosGenerales' });

/** Cambios parciales: al menos un campo. Un SLA en null quita el SLA de esa prioridad. */
export const settingsChangeSchema = z
  .strictObject({
    comisionPorDefecto: percent.optional(),
    itbis: percent.optional(),
    penalidadConfirmada: percent.optional(),
    penalidadEnCamino: percent.optional(),
    toleranciaPuntualidadMinutos: z.number().int().min(0).max(1_440).optional(),
    slaHoras: z.strictObject({ alta: sla.nullable().optional(), media: sla.nullable().optional(), baja: sla.nullable().optional() })
      .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos una prioridad' }).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un parámetro' })
  .meta({ id: 'CambioParametros' });
