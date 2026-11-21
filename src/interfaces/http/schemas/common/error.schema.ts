import { z } from 'zod';

/** Respuesta uniforme de error (Q6). */
export const esquemaError = z
  .object({
    error: z.object({
      codigo: z.string().describe('Código estable para el cliente, por ejemplo `no_encontrado`'),
      mensaje: z.string().describe('Texto para mostrar; nunca lleva datos internos'),
      referencia: z.string().describe('Igual al `X-Correlation-Id` de la respuesta; sirve para buscar el caso en los logs'),
      detalles: z.unknown().optional().describe('Solo en errores 4xx: información segura adicional (por ejemplo, campos inválidos)'),
    }),
  })
  .meta({ id: 'Error' });
