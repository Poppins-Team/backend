import type { ActorContext } from '../../domain/identity/actor.js';
import type { Notifications, Recipient } from '../../domain/notifications/repositories/notifications.js';
import { NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { NotificationService } from './contract.js';

/** El destinatario de las notificaciones propias: la FK que corresponde al rol del actor. */
function recipientOf(actor: ActorContext): Recipient {
  const type = ({ hogar: 'usuario', responsable: 'responsable', personal: 'personal', administrador: 'administrador' } as const)[actor.role];
  return { type, id: actor.profileId };
}

/** Notificaciones propias (CP7.1): las no leídas primero; una ajena o inexistente es 404 (RS-07). */
export function createNotificationService(deps: { notifications: Notifications }): NotificationService {
  return {
    async list(actor, q) {
      const page = normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });
      const r = await deps.notifications.listFor(recipientOf(actor), { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    async markRead(actor, notificationId) {
      if (!(await deps.notifications.markRead(recipientOf(actor), notificationId))) {
        throw new NoEncontrado('Notificación no encontrada', 'notificacion_no_encontrada');
      }
    },

    async markAllRead(actor) {
      return { updated: await deps.notifications.markAllRead(recipientOf(actor)) };
    },
  };
}
