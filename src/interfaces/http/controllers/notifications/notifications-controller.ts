import type { RequestHandler } from 'express';
import type { NotificationService } from '../../../../application/notifications/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { notificationsQuerySchema, noBodySchema } from '../../schemas/notifications/notifications.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

type Handler = (svc: NotificationService) => RequestHandler;

export const listNotificationsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(notificationsQuerySchema, req);
  const p = await svc.list(getActor(res), {
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    ...(q.leida !== undefined ? { read: q.leida === 'true' } : {}),
  });
  res.json({
    elementos: p.items.map((n) => ({
      idNotificacion: n.notificationId, tipo: n.event, mensaje: n.message, leida: n.read, estadoEnvio: n.deliveryState, fecha: n.createdAt.toISOString(),
    })),
    sinLeer: p.unread, pagina: p.page, limite: p.limit, total: p.total,
  });
};

export const markReadController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(noBodySchema, req);
  await svc.markRead(getActor(res), id);
  res.status(204).end();
};

export const markAllReadController: Handler = (svc) => async (req, res) => {
  parseBody(noBodySchema, req);
  res.json({ actualizadas: (await svc.markAllRead(getActor(res))).updated });
};
