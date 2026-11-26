import type { ActorContext } from '../../domain/identity/actor.js';
import type { NotificationRecord } from '../../domain/notifications/repositories/notifications.js';
import type { NotificationEvent } from '../../domain/notifications/repositories/preferences.js';
export type { NotificationEvent };
export { NOTIFICATION_EVENTS } from '../../domain/notifications/repositories/preferences.js';

export interface PreferenceView {
  event: NotificationEvent;
  active: boolean;
}

/** Preferencias de notificación del hogar (CP3.2): una por tipo; desactivar uno no afecta a los demás. */
export interface PreferencesService {
  list(actor: ActorContext): Promise<PreferenceView[]>;
  update(actor: ActorContext, changes: readonly PreferenceView[]): Promise<PreferenceView[]>;
}

export type { NotificationRecord } from '../../domain/notifications/repositories/notifications.js';

/** Un evento de la outbox, tal como lo entrega el worker (CP7.2). */
export interface DomainEvent {
  eventType: string;
  aggregate: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/**
 * `notificar(evento)` (CP7.1, RF-09, §7.3): resuelve los destinatarios, persiste una fila por destinatario (aunque el
 * canal esté silenciado), consulta las preferencias (solo del hogar) y llama a `ServicioPush`. Un evento sin
 * destinatarios en §7.3 no notifica a nadie. Nunca lanza por un fallo del push: queda `estado_envio = error`.
 */
export type Notify = (event: DomainEvent) => Promise<{ notified: number }>;

/** Notificaciones propias (CP7.1): todos los roles; lo ajeno es 404 (RS-07). */
export interface NotificationService {
  list(actor: ActorContext, q: { page?: number; limit?: number }): Promise<{ items: NotificationRecord[]; unread: number; page: number; limit: number; total: number }>;
  markRead(actor: ActorContext, notificationId: string): Promise<void>;
  markAllRead(actor: ActorContext): Promise<{ updated: number }>;
}
