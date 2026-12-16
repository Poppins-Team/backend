import type { Pool } from 'pg';
import type { NotificationRecord, Notifications, Recipient, RecipientType } from '../../../domain/notifications/repositories/notifications.js';
import type { NotificationKind } from '../../../domain/notifications/repositories/preferences.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Notificaciones (módulo notifications, §5.3). */
export const MANDATE: Mandate = 'LE';

/** Columna de cada tipo de destinatario: un valor fijo del código, nunca una entrada del cliente. */
const COLUMN: Readonly<Record<RecipientType, string>> = {
  usuario: 'id_usuario', responsable: 'id_responsable', personal: 'id_personal', administrador: 'id_administrador',
};

export class NotificationsPg extends PgRepository implements Notifications {
  constructor(pool: Pool) {
    super(pool);
  }

  async insert(n: { recipient: Recipient; event: NotificationKind; message: string }): Promise<string> {
    const r = await this.query<{ id: string }>(undefined,
      `insert into public.notificacion (${COLUMN[n.recipient.type]}, tipo_evento, mensaje)
       values ($1, $2::public.tipo_evento_notificacion, $3) returning id_notificacion as id`, [n.recipient.id, n.event, n.message]);
    return r.rows[0]!.id;
  }

  async setDeliveryState(notificationId: string, state: string): Promise<void> {
    await this.query(undefined, 'update public.notificacion set estado_envio = $2 where id_notificacion = $1', [notificationId, state]);
  }

  async listFor(recipient: Recipient, page: { limit: number; offset: number; read?: boolean }): Promise<{ items: NotificationRecord[]; total: number; unread: number }> {
    const column = COLUMN[recipient.type];
    const [rows, count] = await Promise.all([
      this.query<{ id_notificacion: string; tipo_evento: NotificationKind; mensaje: string; leido: boolean; estado_envio: string | null; fecha_creacion: Date }>(undefined,
        `select id_notificacion, tipo_evento, mensaje, leido, estado_envio, fecha_creacion from public.notificacion
          where ${column} = $1 and ($4::boolean is null or leido = $4::boolean)
          order by leido, fecha_creacion desc, id_notificacion limit $2 offset $3`, [recipient.id, page.limit, page.offset, page.read ?? null]),
      // `n` respeta el filtro; `sin_leer` cuenta todas las no leídas de la cuenta.
      this.query<{ n: number; sin_leer: number }>(undefined,
        `select count(*) filter (where $2::boolean is null or leido = $2::boolean)::int as n, count(*) filter (where not leido)::int as sin_leer
           from public.notificacion where ${column} = $1`, [recipient.id, page.read ?? null]),
    ]);
    return {
      total: count.rows[0]?.n ?? 0, unread: count.rows[0]?.sin_leer ?? 0,
      items: rows.rows.map((r) => ({
        notificationId: r.id_notificacion, event: r.tipo_evento, message: r.mensaje, read: r.leido, deliveryState: r.estado_envio, createdAt: r.fecha_creacion,
      })),
    };
  }

  async markRead(recipient: Recipient, notificationId: string): Promise<boolean> {
    const r = await this.query(undefined,
      `update public.notificacion set leido = true where id_notificacion = $1 and ${COLUMN[recipient.type]} = $2`, [notificationId, recipient.id]);
    return (r.rowCount ?? 0) > 0;
  }

  async markAllRead(recipient: Recipient): Promise<number> {
    const r = await this.query(undefined,
      `update public.notificacion set leido = true where ${COLUMN[recipient.type]} = $1 and not leido`, [recipient.id]);
    return r.rowCount ?? 0;
  }
}
