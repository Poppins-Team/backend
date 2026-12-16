import { z } from 'zod';
import { NOTIFICATION_KINDS } from '../../../../application/notifications/contract.js';
import { booleanFlag } from '../admin/list-filters.js';

/** Notificaciones propias (CP7.1). */
export const notificationsQuerySchema = z
  .strictObject({
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
    leida: booleanFlag.optional().describe('true: solo las leídas; false: solo las no leídas; sin él, todas'),
  })
  .meta({ id: 'ConsultaNotificaciones' });

export const notificationsPageSchema = z
  .object({
    elementos: z.array(z.object({
      idNotificacion: z.uuid(), tipo: z.enum(NOTIFICATION_KINDS), mensaje: z.string(), leida: z.boolean(),
      estadoEnvio: z.string().nullable().describe('enviado, silenciado, sin_canal o error'), fecha: z.string(),
    })),
    sinLeer: z.number().int(), pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaNotificaciones' });

export const readAllSchema = z.object({ actualizadas: z.number().int() }).meta({ id: 'LeerTodas' });
export const noBodySchema = z.strictObject({}).meta({ id: 'SinCuerpo' });
