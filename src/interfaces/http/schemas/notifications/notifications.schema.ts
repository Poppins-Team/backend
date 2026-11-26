import { z } from 'zod';
import { NOTIFICATION_EVENTS } from '../../../../application/notifications/contract.js';

/** Notificaciones propias (CP7.1). */
export const esquemaConsultaNotificaciones = z
  .strictObject({
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaNotificaciones' });

export const esquemaPaginaNotificaciones = z
  .object({
    elementos: z.array(z.object({
      idNotificacion: z.uuid(), tipo: z.enum(NOTIFICATION_EVENTS), mensaje: z.string(), leida: z.boolean(),
      estadoEnvio: z.string().nullable().describe('enviado, silenciado, sin_canal o error'), fecha: z.string(),
    })),
    sinLeer: z.number().int(), pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaNotificaciones' });

export const esquemaLeerTodas = z.object({ actualizadas: z.number().int() }).meta({ id: 'LeerTodas' });
export const esquemaSinCuerpo = z.strictObject({}).meta({ id: 'SinCuerpo' });
