import { z } from 'zod';
import { adminReasonSchema } from './admin-reason.schema.js';

/**
 * BACKEND-3 G7 (`send_notifications`): aviso manual a una cuenta (`usuario` es un hogar), a los responsables activos de
 * una empresa o a todas las cuentas activas de un rol. Llega a la bandeja y, si hay dispositivo, por push.
 */
const targets = z.enum(['usuario', 'responsable', 'personal', 'empresa', 'rol']);
const roles = z.enum(['hogar', 'responsable', 'personal']);
const noticeShape = {
  titulo: z.string().trim().min(3).max(80), mensaje: z.string().trim().min(3).max(500),
  destino: targets.describe('usuario (un hogar), responsable, personal, empresa (sus responsables activos) o rol (todas sus cuentas activas)'),
  idDestino: z.uuid().optional().describe('La cuenta o la empresa; no va con destino rol'),
  rol: roles.optional().describe('Solo con destino rol'),
};
const validTarget = (b: { destino: string; idDestino?: string | undefined; rol?: string | undefined }) =>
  b.destino === 'rol' ? b.rol !== undefined && b.idDestino === undefined : b.idDestino !== undefined && b.rol === undefined;
const targetMessage = { message: 'Con destino rol va rol; con los demás, idDestino', path: ['destino'] };

export const adminNoticeSchema = z.strictObject(noticeShape).refine(validTarget, targetMessage);
export const adminNoticeBodySchema = z.strictObject({ ...noticeShape, motivo: adminReasonSchema }).refine(validTarget, targetMessage).meta({ id: 'AvisoAdmin' });

export const adminNoticeSentSchema = z
  .object({
    idAviso: z.uuid(), destino: targets, idDestino: z.uuid().optional(), rol: roles.optional(),
    estado: z.literal('en_cola').describe('El worker lo entrega a cada destinatario (evento aviso_administrador)'),
  })
  .meta({ id: 'AvisoAdminEnviado' });
