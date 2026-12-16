import { randomInt } from 'node:crypto';
import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type {
  AdminTicketChanges, AdminTicketDetail, AdminTicketFilter, AdminTickets, AdminTicketSummary, NewTicket, TicketDetail, TicketMessage, TicketPriority, TicketAuthor, TicketSla, TicketSummary, Tickets, TicketState, TicketType,
} from '../../../domain/support/repositories/tickets.js';
import { likeContains, orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { Conflict } from '../../../shared/errors.js';
import { PgRepository } from '../pg-repository.js';

/** Tickets y sus mensajes (módulo support, §5.3). */
export const MANDATE: Mandate = 'LE';

/** Código legible para el cliente: `TK-` + 6 caracteres Crockford (§7.2). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ticketCode(): string {
  return `TK-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;
}

/**
 * Condición de dueño de un ticket, con el id del dueño en `$2` (RS-07). Es un mapa fijo para que en el SQL solo se
 * interpole texto del código (S6).
 */
const OWNER_CONDITION = {
  household: 't.id_usuario = $2',
  company: companyOwns('$2'),
  admin: 't.id_ticket = $2',
} as const;
type TicketOwner = keyof typeof OWNER_CONDITION;

export class TicketsPg extends PgRepository implements Tickets, AdminTickets, AdminTicketChanges, TicketSla {
  constructor(pool: Pool, private readonly newCode: () => string = ticketCode) {
    super(pool);
  }

  async recalculate(priority: TicketPriority, hours: number | null, tx: Transaction): Promise<number> {
    const r = await this.query(tx,
      `update public.ticket_soporte
          set sla_vencimiento = case when $2::numeric is null then null else fecha_creacion + make_interval(secs => ($2::numeric * 3600)::double precision) end,
              fecha_aviso_sla = null
        where prioridad = $1::public.prioridad_ticket and estado_ticket <> 'resuelto'`, [priority, hours]);
    return r.rowCount ?? 0;
  }

  async dueSoon(from: Date, until: Date, limit: number): Promise<{ ticketId: string; code: string }[]> {
    const r = await this.query<{ id_ticket: string; codigo_ticket: string }>(undefined,
      `select id_ticket, codigo_ticket from public.ticket_soporte
        where estado_ticket <> 'resuelto' and fecha_aviso_sla is null and sla_vencimiento >= $1 and sla_vencimiento < $2
        order by sla_vencimiento, id_ticket limit $3`, [from, until, limit]);
    return r.rows.map((x) => ({ ticketId: x.id_ticket, code: x.codigo_ticket }));
  }

  async markWarned(ticketId: string, at: Date, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      "update public.ticket_soporte set fecha_aviso_sla = $2 where id_ticket = $1 and fecha_aviso_sla is null and estado_ticket <> 'resuelto'", [ticketId, at]);
    return (r.rowCount ?? 0) > 0;
  }

  async open(t: NewTicket, tx: Transaction): Promise<{ ticketId: string; code: string }> {
    // `on conflict do nothing`: un código repetido no aborta la transacción; se reintenta con otro.
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = this.newCode();
      const r = await this.query<{ id: string }>(tx,
        `insert into public.ticket_soporte (id_usuario, id_responsable, id_reserva, codigo_ticket, tipo, prioridad, sla_vencimiento, creado_por_administrador)
         values ($1, $2, $3, $4, $5::public.tipo_ticket, $6::public.prioridad_ticket, $7, $8)
         on conflict (codigo_ticket) do nothing
         returning id_ticket as id`,
        [t.householdId ?? null, t.managerId ?? null, t.bookingId ?? null, code, t.type, t.priority, t.slaDue, t.createdByAdmin ?? null]);
      const ticketId = r.rows[0]?.id;
      if (!ticketId) continue;
      await this.query(tx,
        `insert into public.mensaje_ticket (id_ticket, id_usuario, id_responsable, contenido) values ($1, $2, $3, $4)`,
        [ticketId, t.householdId ?? null, t.managerId ?? null, t.firstMessage]);
      return { ticketId, code };
    }
    throw new Conflict('No se pudo generar el código del ticket', 'duplicate_code');
  }

  async listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }> {
    const r = await this.query<{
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
      type: row.tipo as TicketType,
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

  async getForHousehold(householdId: string, ticketId: string, tx?: Transaction): Promise<TicketDetail | null> {
    return this.loadDetail(ticketId, 'household', householdId, tx);
  }

  async addHouseholdMessage(ticketId: string, householdId: string, content: string, tx: Transaction): Promise<TicketMessage> {
    // Si soporte ya había respondido, el ticket vuelve a quedar en proceso.
    await this.query(tx, "update public.ticket_soporte set estado_ticket = 'en_proceso' where id_ticket = $1 and estado_ticket = 'respondido'", [ticketId]);
    const r = await this.query<{ id_mensaje: string; fecha_creacion: Date }>(tx,
      'insert into public.mensaje_ticket (id_ticket, id_usuario, contenido) values ($1, $2, $3) returning id_mensaje, fecha_creacion',
      [ticketId, householdId, content]);
    const row = r.rows[0]!;
    return { messageId: row.id_mensaje, author: 'hogar', content, createdAt: row.fecha_creacion };
  }

  async listForCompany(companyId: string, filter: { state?: TicketState; codeLike?: string; types?: TicketType[] }, page: { limit: number; offset: number }): Promise<{ items: TicketSummary[]; total: number }> {
    const r = await this.query<{
      id_ticket: string; codigo_ticket: string; tipo: string; prioridad: string; estado_ticket: TicketState;
      id_reserva: string | null; sla_vencimiento: Date | null; fecha_creacion: Date; fecha_actualizacion: Date; total: string;
    }>(undefined,
      `select t.id_ticket, t.codigo_ticket, t.tipo, t.prioridad, t.estado_ticket, t.id_reserva, t.sla_vencimiento, t.fecha_creacion,
              t.fecha_actualizacion, count(*) over () as total
         from public.ticket_soporte t
        where ${companyOwns('$1')}
          and ($4::public.estado_ticket is null or t.estado_ticket = $4::public.estado_ticket)
          and ($5::text is null or ${likeContains('t.codigo_ticket', 5)} or t.tipo::text = any($6::text[]))
        order by t.fecha_creacion desc, t.id_ticket
        limit $2 offset $3`, [companyId, page.limit, page.offset, filter.state ?? null, filter.codeLike ?? null, filter.types ?? []]);
    return {
      total: r.rows[0] ? Number(r.rows[0].total) : 0,
      items: r.rows.map((row) => ({
        ticketId: row.id_ticket, code: row.codigo_ticket, type: row.tipo as TicketType, priority: row.prioridad as TicketPriority,
        state: row.estado_ticket, bookingId: row.id_reserva, slaDue: row.sla_vencimiento, createdAt: row.fecha_creacion, updatedAt: row.fecha_actualizacion,
      })),
    };
  }

  async getForCompany(companyId: string, ticketId: string, tx?: Transaction): Promise<TicketDetail | null> {
    return this.loadDetail(ticketId, 'company', companyId, tx);
  }

  async addManagerMessage(ticketId: string, managerId: string, content: string, tx: Transaction): Promise<TicketMessage> {
    await this.query(tx, "update public.ticket_soporte set estado_ticket = 'en_proceso' where id_ticket = $1 and estado_ticket = 'respondido'", [ticketId]);
    const r = await this.query<{ id_mensaje: string; fecha_creacion: Date }>(tx,
      'insert into public.mensaje_ticket (id_ticket, id_responsable, contenido) values ($1, $2, $3) returning id_mensaje, fecha_creacion',
      [ticketId, managerId, content]);
    const row = r.rows[0]!;
    return { messageId: row.id_mensaje, author: 'empresa', content, createdAt: row.fecha_creacion };
  }

  async listForAdmin(
    filter: AdminTicketFilter, now: Date, warnUntil: Date,
    page: { limit: number; offset: number },
  ): Promise<{ items: AdminTicketSummary[]; total: number }> {
    // SLA: vencido = ya pasó y no está resuelto; por vencer = vence entre ahora y `warnUntil`.
    const where = `where ($1::public.estado_ticket is null or t.estado_ticket = $1::public.estado_ticket)
                     and ($2::public.prioridad_ticket is null or t.prioridad = $2::public.prioridad_ticket)
                     and ($3::text is null
                          or ($3::text = 'vencido' and t.estado_ticket <> 'resuelto' and t.sla_vencimiento < $4::timestamptz)
                          or ($3::text = 'por_vencer' and t.estado_ticket <> 'resuelto' and t.sla_vencimiento >= $4::timestamptz and t.sla_vencimiento < $5::timestamptz))
                     and ($6::uuid is null or ${companyOwns('$6')})
                     and ($7::public.tipo_ticket is null or t.tipo = $7::public.tipo_ticket)
                     and ($8::text is null or ($8::text = 'hogar' and t.id_usuario is not null) or ($8::text = 'empresa' and t.id_responsable is not null))
                     and ($9::text is null or upper(t.codigo_ticket) = upper($9::text))
                     and ($10::uuid is null or t.id_administrador = $10::uuid)
                     and ($11::timestamptz is null or t.fecha_creacion >= $11::timestamptz)
                     and ($12::timestamptz is null or t.fecha_creacion < $12::timestamptz)`;
    const params = [filter.state ?? null, filter.priority ?? null, filter.sla ?? null, now, warnUntil, filter.companyId ?? null, filter.type ?? null,
      filter.openedBy ?? null, filter.code ?? null, filter.assignedAdminId ?? null, filter.from ?? null, filter.to ?? null];
    const order = orderClause({
      createdAt: 't.fecha_creacion', slaDue: 't.sla_vencimiento', priority: "case t.prioridad when 'alta' then 3 when 'media' then 2 else 1 end",
    }, filter.sort, filter.direction, 't.sla_vencimiento nulls last, t.fecha_creacion, t.id_ticket', 't.id_ticket');
    const [rows, count] = await Promise.all([
      this.query<{
        id_ticket: string; codigo_ticket: string; tipo: TicketType; prioridad: TicketPriority; estado_ticket: TicketState; id_reserva: string | null;
        sla_vencimiento: Date | null; fecha_creacion: Date; fecha_actualizacion: Date; id_usuario: string | null; id_administrador: string | null;
        id_empresa: string | null; nombre_comercial: string;
      }>(undefined,
        `select t.id_ticket, t.codigo_ticket, t.tipo, t.prioridad, t.estado_ticket, t.id_reserva, t.sla_vencimiento, t.fecha_creacion,
                t.fecha_actualizacion, t.id_usuario, t.id_administrador, em.id_empresa, em.nombre_comercial
           from public.ticket_soporte t
           left join public.responsable_empresa re on re.id_responsable = t.id_responsable
           left join public.reserva rv on rv.id_reserva = t.id_reserva
           left join public.empresa em on em.id_empresa = coalesce(re.id_empresa, rv.id_empresa)
          ${where}
          order by ${order}
          limit $13 offset $14`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.ticket_soporte t ${where}`, params),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((row) => ({
        ticketId: row.id_ticket, code: row.codigo_ticket, type: row.tipo, priority: row.prioridad, state: row.estado_ticket, bookingId: row.id_reserva,
        slaDue: row.sla_vencimiento, createdAt: row.fecha_creacion, updatedAt: row.fecha_actualizacion,
        openedBy: row.id_usuario !== null ? 'hogar' as const : 'empresa' as const, assignedAdminId: row.id_administrador,
        company: row.id_empresa ? { companyId: row.id_empresa, tradeName: row.nombre_comercial } : null,
      })),
    };
  }

  async getForAdmin(ticketId: string, tx?: Transaction): Promise<AdminTicketDetail | null> {
    const detail = await this.loadDetail(ticketId, 'admin', ticketId, tx);
    if (!detail) return null;
    const who = (await this.query<{ id_usuario: string | null; id_responsable: string | null; id_administrador: string | null }>(tx,
      'select id_usuario, id_responsable, id_administrador from public.ticket_soporte where id_ticket = $1', [ticketId])).rows[0]!;
    const company = (await this.query<{ id_empresa: string | null; nombre_comercial: string }>(tx,
      `select em.id_empresa, em.nombre_comercial
         from public.ticket_soporte t
         left join public.responsable_empresa re on re.id_responsable = t.id_responsable
         left join public.reserva rv on rv.id_reserva = t.id_reserva
         left join public.empresa em on em.id_empresa = coalesce(re.id_empresa, rv.id_empresa)
        where t.id_ticket = $1`, [ticketId])).rows[0]!;
    return {
      ...detail, openedBy: who.id_usuario !== null ? 'hogar' : 'empresa', householdId: who.id_usuario, managerId: who.id_responsable,
      assignedAdminId: who.id_administrador,
      company: company.id_empresa ? { companyId: company.id_empresa, tradeName: company.nombre_comercial } : null,
    };
  }

  async author(ticketId: string, tx?: Transaction): Promise<TicketAuthor | null> {
    const r = (await this.query<{ id_usuario: string | null; id_empresa: string | null; id_reserva: string | null }>(tx,
      `select t.id_usuario, re.id_empresa, t.id_reserva
         from public.ticket_soporte t
         left join public.responsable_empresa re on re.id_responsable = t.id_responsable
        where t.id_ticket = $1`, [ticketId])).rows[0];
    return r ? { householdId: r.id_usuario, companyId: r.id_empresa, bookingId: r.id_reserva } : null;
  }

  async lockForAdmin(ticketId: string, tx: Transaction): Promise<{ state: TicketState; householdId: string | null; managerId: string | null } | null> {
    const r = (await this.query<{ estado_ticket: TicketState; id_usuario: string | null; id_responsable: string | null }>(tx,
      'select estado_ticket, id_usuario, id_responsable from public.ticket_soporte where id_ticket = $1 for update', [ticketId])).rows[0];
    return r ? { state: r.estado_ticket, householdId: r.id_usuario, managerId: r.id_responsable } : null;
  }

  async assign(ticketId: string, adminId: string, tx: Transaction): Promise<void> {
    await this.query(tx,
      `update public.ticket_soporte set id_administrador = $2,
              estado_ticket = case when estado_ticket = 'abierto' then 'en_proceso'::public.estado_ticket else estado_ticket end
        where id_ticket = $1`, [ticketId, adminId]);
  }

  async addAdminMessage(ticketId: string, adminId: string, content: string, tx: Transaction): Promise<TicketMessage> {
    await this.query(tx, "update public.ticket_soporte set estado_ticket = 'respondido' where id_ticket = $1", [ticketId]);
    const r = await this.query<{ id_mensaje: string; fecha_creacion: Date }>(tx,
      'insert into public.mensaje_ticket (id_ticket, id_administrador, contenido) values ($1, $2, $3) returning id_mensaje, fecha_creacion',
      [ticketId, adminId, content]);
    const row = r.rows[0]!;
    return { messageId: row.id_mensaje, author: 'soporte', content, createdAt: row.fecha_creacion };
  }

  async reopen(ticketId: string, tx: Transaction): Promise<void> {
    await this.query(tx,
      `update public.ticket_soporte
          set estado_ticket = case when id_administrador is null then 'abierto'::public.estado_ticket else 'en_proceso'::public.estado_ticket end,
              resolucion = null, fecha_resolucion = null
        where id_ticket = $1`, [ticketId]);
  }

  async reclassify(ticketId: string, change: { type: TicketType; priority: TicketPriority; slaHours: number | null }, tx: Transaction): Promise<void> {
    await this.query(tx,
      `with nuevo as (
         select case when $4::numeric is null then null else fecha_creacion + make_interval(secs => ($4::numeric * 3600)::double precision) end as sla
           from public.ticket_soporte where id_ticket = $1)
       update public.ticket_soporte t
          set tipo = $2::public.tipo_ticket, prioridad = $3::public.prioridad_ticket, sla_vencimiento = nuevo.sla,
              fecha_aviso_sla = case when t.sla_vencimiento is distinct from nuevo.sla then null else t.fecha_aviso_sla end
         from nuevo
        where t.id_ticket = $1`, [ticketId, change.type, change.priority, change.slaHours]);
  }

  async resolve(ticketId: string, resolution: string, tx: Transaction): Promise<void> {
    await this.query(tx,
      "update public.ticket_soporte set estado_ticket = 'resuelto', resolucion = $2, fecha_resolucion = now() where id_ticket = $1", [ticketId, resolution]);
  }

  /** Detalle con su hilo, si la condición de `owner` (con el dueño en `$2`) se cumple; si no, null (RS-07). */
  private async loadDetail(ticketId: string, owner: TicketOwner, ownerId: string, tx?: Transaction): Promise<TicketDetail | null> {
    const t = (await this.query<{
      codigo_ticket: string; tipo: string; prioridad: string; estado_ticket: TicketState; id_reserva: string | null;
      sla_vencimiento: Date | null; fecha_creacion: Date; fecha_actualizacion: Date; resolucion: string | null; fecha_resolucion: Date | null;
    }>(tx,
      `select t.codigo_ticket, t.tipo, t.prioridad, t.estado_ticket, t.id_reserva, t.sla_vencimiento, t.fecha_creacion, t.fecha_actualizacion,
              t.resolucion, t.fecha_resolucion
         from public.ticket_soporte t where t.id_ticket = $1 and ${OWNER_CONDITION[owner]}`, [ticketId, ownerId])).rows[0];
    if (!t) return null;
    const messages = (await this.query<{ id_mensaje: string; contenido: string; fecha_creacion: Date; id_responsable: string | null; id_administrador: string | null }>(tx,
      `select id_mensaje, contenido, fecha_creacion, id_responsable, id_administrador
         from public.mensaje_ticket where id_ticket = $1 order by fecha_creacion, id_mensaje`, [ticketId])).rows;
    return {
      ticketId, code: t.codigo_ticket, type: t.tipo as TicketType, priority: t.prioridad as TicketPriority, state: t.estado_ticket,
      bookingId: t.id_reserva, slaDue: t.sla_vencimiento, createdAt: t.fecha_creacion, updatedAt: t.fecha_actualizacion,
      resolution: t.resolucion, resolvedAt: t.fecha_resolucion,
      // El autor sale de la FK que tiene el mensaje; el id del administrador nunca se expone.
      messages: messages.map((m) => ({
        messageId: m.id_mensaje, content: m.contenido, createdAt: m.fecha_creacion,
        author: m.id_responsable !== null ? 'empresa' as const : m.id_administrador !== null ? 'soporte' as const : 'hogar' as const,
      })),
    };
  }
}

/**
 * Tickets de una empresa: los que abrieron sus responsables y los de sus reservas (§6.5). `param` es el marcador del
 * id de la empresa (`$1`, `$2`…), siempre uno fijo del código: el valor va como parámetro, nunca en el texto.
 */
function companyOwns(param: '$1' | '$2' | '$6'): string {
  return `(t.id_responsable in (select re.id_responsable from public.responsable_empresa re where re.id_empresa = ${param})
  or t.id_reserva in (select r.id_reserva from public.reserva r where r.id_empresa = ${param}))`;
}
