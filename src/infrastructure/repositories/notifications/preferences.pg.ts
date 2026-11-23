import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { NotificationEvent, NotificationPreferences } from '../../../domain/notifications/repositories/preferences.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Preferencias de notificación (módulo notifications, §5.3). */
export const MANDATO: Mandato = 'LE';

export class NotificationPreferencesPg extends RepositorioPg implements NotificationPreferences {
  constructor(pool: Pool) {
    super(pool);
  }

  async stored(userId: string): Promise<Partial<Record<NotificationEvent, boolean>>> {
    const r = await this.consultar<{ tipo_evento_notificacion: NotificationEvent; activo: boolean }>(undefined,
      'select tipo_evento_notificacion, activo from public.preferencia_notificacion where id_usuario = $1', [userId]);
    return Object.fromEntries(r.rows.map((p) => [p.tipo_evento_notificacion, p.activo]));
  }

  async upsert(userId: string, changes: readonly { event: NotificationEvent; active: boolean }[], tx: Transaccion): Promise<void> {
    // Una fila por tipo (uq_preferencia_usuario_evento): cambiar uno no toca los demás.
    for (const c of changes) {
      await this.consultar(tx,
        `insert into public.preferencia_notificacion (id_usuario, tipo_evento_notificacion, activo)
         values ($1, $2::public.tipo_evento_notificacion, $3)
         on conflict (id_usuario, tipo_evento_notificacion) do update set activo = excluded.activo`,
        [userId, c.event, c.active]);
    }
  }
}
