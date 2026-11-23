import type { ActorContext } from '../../domain/identity/actor.js';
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
