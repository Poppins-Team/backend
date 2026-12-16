import type { Pool } from 'pg';
import type { ClaimedEvent, Outbox, OutboxEvent, OutboxQueue, OutboxRequeue, RequeueOutcome } from '../../../domain/audit/repositories/outbox.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** `interno.outbox` (módulo audit): lo inserta cualquier caso de uso; el worker lo marca (CP7.2). */
export const MANDATE: Mandate = 'LE';

export class OutboxPg extends PgRepository implements Outbox, OutboxQueue, OutboxRequeue {
  constructor(pool: Pool) {
    super(pool);
  }

  async enqueue(e: OutboxEvent, tx: Transaction): Promise<void> {
    await this.query(tx,
      `insert into interno.outbox (tipo_evento, agregado, id_agregado, payload) values ($1, $2, $3, $4::jsonb)`,
      [e.eventType, e.aggregate, e.aggregateId, JSON.stringify(e.payload ?? {})]);
  }

  async claim(limit: number, leaseSeconds: number, onlyIds?: readonly string[]): Promise<ClaimedEvent[]> {
    // Una sola sentencia: bloquea con SKIP LOCKED, corre `proximo_intento` (la reserva) y libera al terminar.
    const r = await this.query<{ id: string; tipo_evento: string; agregado: string; id_agregado: string; payload: Record<string, unknown>; intentos: number }>(undefined,
      `with tomados as (
         select id from interno.outbox
          where estado = 'pendiente' and proximo_intento <= now()
            and ($3::uuid[] is null or id = any($3::uuid[]))
          order by fecha_creacion, id
          limit $1
          for update skip locked)
       update interno.outbox o set proximo_intento = now() + make_interval(secs => $2)
         from tomados t where o.id = t.id
       returning o.id, o.tipo_evento, o.agregado, o.id_agregado, o.payload, o.intentos`,
      [limit, leaseSeconds, onlyIds ? [...onlyIds] : null]);
    return r.rows.map((x) => ({ id: x.id, eventType: x.tipo_evento, aggregate: x.agregado, aggregateId: x.id_agregado, payload: x.payload ?? {}, tries: x.intentos }));
  }

  async markPublished(id: string): Promise<void> {
    await this.query(undefined,
      "update interno.outbox set estado = 'publicado', fecha_publicacion = now(), ultimo_error = null where id = $1", [id]);
  }

  async markFailed(id: string, error: string, retryAt: Date | null): Promise<void> {
    await this.query(undefined,
      `update interno.outbox
          set intentos = intentos + 1, ultimo_error = left($2, 500),
              estado = case when $3::timestamptz is null then 'error' else 'pendiente' end,
              proximo_intento = coalesce($3::timestamptz, proximo_intento)
        where id = $1`, [id, error, retryAt]);
  }

  async requeueExhausted(eventId: string, eventType: string, tx: Transaction): Promise<RequeueOutcome> {
    const r = await this.query<{ estado: string; id_agregado: string }>(tx,
      `select estado, id_agregado from interno.outbox where id = $1 and tipo_evento = $2 for update`,
      [eventId, eventType]);
    if (r.rowCount === 0) return { result: 'not_found' };
    const row = r.rows[0]!;
    if (row.estado !== 'error') return { result: 'not_exhausted' };
    await this.query(tx,
      `update interno.outbox set estado = 'pendiente', intentos = 0, ultimo_error = null, proximo_intento = now() where id = $1`,
      [eventId]);
    return { result: 'requeued', aggregateId: row.id_agregado };
  }
}
