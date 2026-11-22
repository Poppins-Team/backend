import { randomInt } from 'node:crypto';
import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { NewTicket, Tickets } from '../../../domain/support/repositories/tickets.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Tickets y sus mensajes (módulo support, §5.3). */
export const MANDATO: Mandato = 'LE';

/** Código legible para el cliente: `TCK-` + 10 caracteres Crockford (sin letras confundibles). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ticketCode(): string {
  return `TCK-${Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;
}

export class TicketsPg extends RepositorioPg implements Tickets {
  constructor(pool: Pool, private readonly newCode: () => string = ticketCode) {
    super(pool);
  }

  async open(t: NewTicket, tx: Transaccion): Promise<{ ticketId: string; code: string }> {
    const code = this.newCode();
    const r = await this.consultar<{ id: string }>(tx,
      `insert into public.ticket_soporte (id_usuario, id_responsable, id_reserva, codigo_ticket, tipo, prioridad, sla_vencimiento)
       values ($1, $2, $3, $4, $5::public.tipo_ticket, $6::public.prioridad_ticket, $7)
       returning id_ticket as id`,
      [t.householdId ?? null, t.managerId ?? null, t.bookingId ?? null, code, t.type, t.priority, t.slaDue]);
    const ticketId = r.rows[0]!.id;
    await this.consultar(tx,
      `insert into public.mensaje_ticket (id_ticket, id_usuario, id_responsable, contenido) values ($1, $2, $3, $4)`,
      [ticketId, t.householdId ?? null, t.managerId ?? null, t.firstMessage]);
    return { ticketId, code };
  }
}
