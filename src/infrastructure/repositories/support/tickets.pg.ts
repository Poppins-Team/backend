import { randomInt } from 'node:crypto';
import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { NewTicket, TicketDetail, TicketMessage, TicketSummary, Tickets, TicketState } from '../../../domain/support/repositories/tickets.js';
import type { Mandato } from '../../../shared/mandate.js';
import { Conflicto } from '../../../shared/errors.js';
import { RepositorioPg } from '../pg-repository.js';

/** Tickets y sus mensajes (módulo support, §5.3). */
export const MANDATO: Mandato = 'LE';

/** Código legible para el cliente: `TK-` + 6 caracteres Crockford (?7.2). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ticketCode(): string {
  return `TK-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;
}

export class TicketsPg extends RepositorioPg implements Tickets {
  constructor(pool: Pool, private readonly newCode: () => string = ticketCode) {
    super(pool);
  }

  async open(t: NewTicket, tx: Transaccion): Promise<{ ticketId: string; code: string }> {
    // `on conflict do nothing`: un código repetido no aborta la transacción; se reintenta con otro.
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = this.newCode();
      const r = await this.consultar<{ id: string }>(tx,
        `insert into public.ticket_soporte (id_usuario, id_responsable, id_reserva, codigo_ticket, tipo, prioridad, sla_vencimiento)
         values ($1, $2, $3, $4, $5::public.tipo_ticket, $6::public.prioridad_ticket, $7)
         on conflict (codigo_ticket) do nothing
         returning id_ticket as id`,
        [t.householdId ?? null, t.managerId ?? null, t.bookingId ?? null, code, t.type, t.priority, t.slaDue]);
      const ticketId = r.rows[0]?.id;
      if (!ticketId) continue;
      await this.consultar(tx,
        `insert into public.mensaje_ticket (id_ticket, id_usuario, id_responsable, contenido) values ($1, $2, $3, $4)`,
        [ticketId, t.householdId ?? null, t.managerId ?? null, t.firstMessage]);
      return { ticketId, code };
    }
    throw new Conflicto('No se pudo generar el código del ticket', 'codigo_repetido');
  }

  async listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }> {
    const r = await this.consultar<{
      id_ticket: string; codigo_ticket: string; tipo: string; prioridad: string; estado_ticket: TicketState;
      id_reserva: string | null; sla_vencimiento: Date | null; fecha_creacion: Date; fecha_actualizacion: Date;
      total: string;
    }>(undefined,
      `select id_ticket, codigo_ticket, tipo, prioridad, estado_ticket, id_reserva, sla_vencimiento, fecha_creacion, fecha_actualizacion,
              count(*) over () as total
       from public.ticket_soporte
       where id_usuario = $1
       order by fecha_creacion desc, id_ticket
       limit $2 offset $3`,
      [householdId, page.limit, page.offset]);

    const items: TicketSummary[] = r.rows.map((row) => ({
      ticketId: row.id_ticket,
      code: row.codigo_ticket,
      type: row.tipo as 'problema_servicio' | 'cobro_incorrecto' | 'cancelacion' | 'calidad' | 'otro',
      priority: row.prioridad as 'alta' | 'media' | 'baja',
      state: row.estado_ticket,
      bookingId: row.id_reserva,
      slaDue: row.sla_vencimiento,
      createdAt: row.fecha_creacion,
      updatedAt: row.fecha_actualizacion,
    }));

    const total = r.rows[0] ? Number(r.rows[0].total) : 0;
    return { items, total };
  }

  async getForHousehold(householdId: string, ticketId: string, tx?: Transaccion): Promise<TicketDetail | null> {
    // Primero obtener el ticket
    const ticketRow = (await this.consultar<{
      codigo_ticket: string; tipo: string; prioridad: string; estado_ticket: TicketState;
      id_reserva: string | null; sla_vencimiento: Date | null; fecha_creacion: Date; fecha_actualizacion: Date;
      id_usuario: string | null; id_responsable: string | null; id_administrador: string | null;
      resolucion: string | null; fecha_resolucion: Date | null;
    }>(tx,
      `select codigo_ticket, tipo, prioridad, estado_ticket, id_reserva, sla_vencimiento, fecha_creacion, fecha_actualizacion,
              id_usuario, id_responsable, id_administrador, resolucion, fecha_resolucion
       from public.ticket_soporte
       where id_ticket = $1 and id_usuario = $2`,
      [ticketId, householdId])).rows[0];

    if (!ticketRow) return null;

    // Obtener los mensajes del ticket
    const messageRows = (await this.consultar<{
      id_mensaje: string; contenido: string; fecha_creacion: Date;
      id_usuario: string | null; id_responsable: string | null; id_administrador: string | null;
    }>(tx,
      `select id_mensaje, contenido, fecha_creacion, id_usuario, id_responsable, id_administrador
       from public.mensaje_ticket
       where id_ticket = $1
       order by fecha_creacion, id_mensaje`,
      [ticketId])).rows;

    // Determinar el autor de cada mensaje
    const messages: TicketMessage[] = messageRows.map((row) => {
      let msgAuthor: 'hogar' | 'empresa' | 'soporte' = 'hogar';
      if (row.id_responsable !== null) {
        msgAuthor = 'empresa';
      } else if (row.id_administrador !== null) {
        msgAuthor = 'soporte';
      }
      return {
        messageId: row.id_mensaje,
        author: msgAuthor,
        content: row.contenido,
        createdAt: row.fecha_creacion,
      };
    });

    return {
      ticketId,
      code: ticketRow.codigo_ticket,
      type: ticketRow.tipo as 'problema_servicio' | 'cobro_incorrecto' | 'cancelacion' | 'calidad' | 'otro',
      priority: ticketRow.prioridad as 'alta' | 'media' | 'baja',
      state: ticketRow.estado_ticket,
      bookingId: ticketRow.id_reserva,
      slaDue: ticketRow.sla_vencimiento,
      createdAt: ticketRow.fecha_creacion,
      updatedAt: ticketRow.fecha_actualizacion,
      resolution: ticketRow.resolucion,
      resolvedAt: ticketRow.fecha_resolucion,
      messages,
    };
  }

  async addHouseholdMessage(ticketId: string, householdId: string, content: string, tx: Transaccion): Promise<TicketMessage> {
    // Verificar el estado del ticket y actualizarlo si está respondido
    await this.consultar(tx,
      `update public.ticket_soporte set estado_ticket = 'en_proceso'
       where id_ticket = $1 and estado_ticket = 'respondido'`,
      [ticketId]);

    const r = await this.consultar<{
      id_mensaje: string; fecha_creacion: Date;
    }>(tx,
      `insert into public.mensaje_ticket (id_ticket, id_usuario, contenido)
       values ($1, $2, $3)
       returning id_mensaje, fecha_creacion`,
      [ticketId, householdId, content]);

    const row = r.rows[0]!;
    return {
      messageId: row.id_mensaje,
      author: 'hogar',
      content,
      createdAt: row.fecha_creacion,
    };
  }
}