import type { Pool } from 'pg';
import type { Outbox, OutboxEvent } from '../../../domain/audit/repositories/outbox.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** `interno.outbox` (módulo audit): lo inserta cualquier caso de uso; el worker lo marca (CP7.2). */
export const MANDATO: Mandato = 'LE';

export class OutboxPg extends RepositorioPg implements Outbox {
  constructor(pool: Pool) {
    super(pool);
  }

  async enqueue(e: OutboxEvent, tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      `insert into interno.outbox (tipo_evento, agregado, id_agregado, payload) values ($1, $2, $3, $4::jsonb)`,
      [e.eventType, e.aggregate, e.aggregateId, JSON.stringify(e.payload ?? {})]);
  }
}
