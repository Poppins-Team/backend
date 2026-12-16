import type { ActorContext } from '../../domain/identity/actor.js';
import type { NoticeTarget, NotificationRecord } from '../../domain/notifications/repositories/notifications.js';
import type { NotificationEvent } from '../../domain/notifications/repositories/preferences.js';
import type { DevicePlatform } from '../../domain/notifications/repositories/devices.js';
export type { NotificationEvent };
export { NOTIFICATION_EVENTS, NOTIFICATION_KINDS } from '../../domain/notifications/repositories/preferences.js';

export interface PreferenceView {
  event: NotificationEvent;
  active: boolean;
}

/** Preferencias de notificación del hogar (CP3.2): una por tipo; desactivar uno no afecta a los demás. */
export interface PreferencesService {
  list(actor: ActorContext): Promise<PreferenceView[]>;
  update(actor: ActorContext, changes: readonly PreferenceView[]): Promise<PreferenceView[]>;
}

export type { NoticeTarget, NotificationRecord } from '../../domain/notifications/repositories/notifications.js';

/**
 * BACKEND-3 G7 (`send_notifications`): aviso manual del administrador a una cuenta, a los responsables de una empresa o
 * a todas las cuentas activas de un rol. Se entrega por la outbox (evento `aviso_administrador`); una cuenta o empresa
 * inexistente es 404.
 */
export interface AdminNoticeService {
  send(actor: ActorContext, input: { title: string; message: string; target: NoticeTarget }, reason: string): Promise<{ noticeId: string; target: NoticeTarget }>;
}

/** Un evento de la outbox, tal como lo entrega el worker (CP7.2). */
export interface DomainEvent {
  eventType: string;
  aggregate: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/**
 * `notificar(evento)` (CP7.1, RF-09, §7.3): resuelve los destinatarios, persiste una fila por destinatario (aunque el
 * canal esté silenciado), consulta las preferencias (solo del hogar) y llama a `PushService`. Un evento sin
 * destinatarios en §7.3 no notifica a nadie. Nunca lanza por un fallo del push: queda `estado_envio = error`.
 */
export type Notify = (event: DomainEvent) => Promise<{ notified: number }>;

/** Notificaciones propias (CP7.1): todos los roles; lo ajeno es 404 (RS-07). */
export interface NotificationService {
  list(actor: ActorContext, q: { page?: number; limit?: number; read?: boolean }): Promise<{ items: NotificationRecord[]; unread: number; page: number; limit: number; total: number }>;
  markRead(actor: ActorContext, notificationId: string): Promise<void>;
  markAllRead(actor: ActorContext): Promise<{ updated: number }>;
}

export type { DevicePlatform } from '../../domain/notifications/repositories/devices.js';
export { DEVICE_PLATFORMS } from '../../domain/notifications/repositories/devices.js';

/** Dispositivos para push (CO-6): `POST /dispositivos` y `DELETE /dispositivos/{token}`. */
export interface DeviceService {
  /** Idempotente: repetir el token solo actualiza su último uso. */
  register(actor: ActorContext, input: { token: string; platform: DevicePlatform }): Promise<void>;
  /** Idempotente: si el token no es de esta cuenta o no existe, no hace nada. */
  remove(actor: ActorContext, token: string): Promise<void>;
  /** Borra todos los de la cuenta (cerrar sesiones). */
  removeAllOf(authId: string): Promise<void>;
}
