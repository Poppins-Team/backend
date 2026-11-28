import { z } from 'zod';

export const healthStatusSchema = z
  .object({
    estado: z.enum(['ok', 'degradado']),
    componentes: z.record(z.string(), z.enum(['ok', 'falla'])),
    fecha: z.string().describe('Fecha ISO 8601'),
  })
  .meta({ id: 'EstadoSalud' });
