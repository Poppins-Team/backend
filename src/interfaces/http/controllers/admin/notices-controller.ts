import type { RequestHandler } from 'express';
import type { AdminNoticeService, NoticeTarget } from '../../../../application/notifications/contract.js';
import { getActor, getAdminReason } from '../../request-context.js';
import { adminNoticeSchema } from '../../schemas/admin/notices.schema.js';
import { parseBody } from '../../validation.js';

/** BACKEND-3 G7: aviso manual; responde 202 porque la entrega la hace el worker. */
export const sendNoticeController = (svc: AdminNoticeService): RequestHandler => async (req, res) => {
  const b = parseBody(adminNoticeSchema, req);
  const target: NoticeTarget = b.destino === 'rol' ? { type: 'rol', role: b.rol ?? 'hogar' } : { type: b.destino, id: b.idDestino ?? '' };
  const sent = await svc.send(getActor(res), { title: b.titulo, message: b.mensaje, target }, getAdminReason(res));
  res.status(202).json({
    idAviso: sent.noticeId, destino: b.destino, ...(b.idDestino ? { idDestino: b.idDestino } : {}), ...(b.rol ? { rol: b.rol } : {}), estado: 'en_cola',
  });
};
