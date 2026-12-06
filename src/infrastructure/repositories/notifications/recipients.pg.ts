import type { Pool } from 'pg';
import type { BookingParties, NotificationRecipients } from '../../../domain/notifications/repositories/notifications.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Destinatarios de cada evento (módulo notifications, §5.3): vista cruzada de solo lectura. */
export const MANDATE: Mandate = 'L';

/** Responsables activos de una empresa (§7.3: "responsables"). */
const ACTIVE_MANAGERS = `array(select re.id_responsable from public.responsable_empresa re
  where re.id_empresa = r.id_empresa and re.estado_cuenta = 'activo' order by re.id_responsable)`;

export class NotificationRecipientsPg extends PgRepository implements NotificationRecipients {
  constructor(pool: Pool) {
    super(pool);
  }

  async booking(bookingId: string): Promise<BookingParties | null> {
    const r = (await this.query<{ codigo_reserva: string; id_usuario: string; id_personal: string | null; responsables: string[] }>(undefined,
      `select r.codigo_reserva, r.id_usuario, r.id_personal, ${ACTIVE_MANAGERS} as responsables
         from public.reserva r where r.id_reserva = $1`, [bookingId])).rows[0];
    return r ? { code: r.codigo_reserva, householdId: r.id_usuario, staffId: r.id_personal, managerIds: r.responsables } : null;
  }

  async adminsByLevels(levels: readonly string[]): Promise<string[]> {
    const r = await this.query<{ id_administrador: string }>(undefined,
      `select id_administrador from public.administrador
        where nivel_permiso::text = any($1::text[]) and id_auth is not null order by id_administrador`, [[...levels]]);
    return r.rows.map((x) => x.id_administrador);
  }

  async ticket(ticketId: string): Promise<{ code: string; type: string; householdId: string | null; managerId: string | null; bookingManagerIds: string[] } | null> {
    const t = (await this.query<{ codigo_ticket: string; tipo: string; id_usuario: string | null; id_responsable: string | null; responsables: string[] | null }>(undefined,
      `select t.codigo_ticket, t.tipo::text as tipo, t.id_usuario, t.id_responsable,
              (select ${ACTIVE_MANAGERS} from public.reserva r where r.id_reserva = t.id_reserva) as responsables
         from public.ticket_soporte t where t.id_ticket = $1`, [ticketId])).rows[0];
    return t ? { code: t.codigo_ticket, type: t.tipo, householdId: t.id_usuario, managerId: t.id_responsable, bookingManagerIds: t.responsables ?? [] } : null;
  }

  async review(reviewId: string): Promise<{ bookingCode: string; managerIds: string[] } | null> {
    const r = (await this.query<{ codigo_reserva: string; responsables: string[] }>(undefined,
      `select r.codigo_reserva, ${ACTIVE_MANAGERS} as responsables
         from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva where rs.id_resena = $1`, [reviewId])).rows[0];
    return r ? { bookingCode: r.codigo_reserva, managerIds: r.responsables } : null;
  }

  async incident(incidentId: string): Promise<{ bookingCode: string; managerIds: string[] } | null> {
    const r = (await this.query<{ codigo_reserva: string; responsables: string[] }>(undefined,
      `select r.codigo_reserva, ${ACTIVE_MANAGERS} as responsables
         from public.incidencia i join public.reserva r on r.id_reserva = i.id_reserva where i.id_incidencia = $1`, [incidentId])).rows[0];
    return r ? { bookingCode: r.codigo_reserva, managerIds: r.responsables } : null;
  }
}
