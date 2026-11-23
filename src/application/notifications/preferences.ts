import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { NOTIFICATION_EVENTS, type NotificationPreferences } from '../../domain/notifications/repositories/preferences.js';
import type { PreferencesService } from './contract.js';

/** Todos los tipos de evento con su estado: sin fila guardada, el tipo está activo (§7.3). */
export function createPreferencesService(deps: { preferences: NotificationPreferences; unitOfWork: UnidadDeTrabajo }): PreferencesService {
  async function list(userId: string) {
    const stored = await deps.preferences.stored(userId);
    return NOTIFICATION_EVENTS.map((event) => ({ event, active: stored[event] ?? true }));
  }
  return {
    list: (actor) => list(actor.profileId),
    async update(actor, changes) {
      await deps.unitOfWork.ejecutar((tx) => deps.preferences.upsert(actor.profileId, changes, tx));
      return list(actor.profileId);
    },
  };
}
