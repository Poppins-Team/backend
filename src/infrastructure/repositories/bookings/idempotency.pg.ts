import type { Pool } from 'pg';
import type { IdempotencyPurge, IdempotencyStore, IdempotentRecord } from '../../../domain/bookings/repositories/bookings.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import { Conflict } from '../../../shared/errors.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** `interno.idempotencia` (módulo bookings, Anexo B). */
export const MANDATE: Mandate = 'LE';

export class IdempotencyStorePg extends PgRepository implements IdempotencyStore, IdempotencyPurge {
  constructor(pool: Pool) {
    super(pool);
  }

  async purgeExpired(): Promise<number> {
    const r = await this.query(undefined, 'delete from interno.idempotencia where expira <= now()', []);
    return r.rowCount ?? 0;
  }

  async find(key: string, authId: string, route: string): Promise<IdempotentRecord | null> {
    const row = (await this.query<{ hash_cuerpo: string; codigo_http: number; respuesta: unknown; expira: Date }>(undefined,
      `select hash_cuerpo, codigo_http, respuesta, expira from interno.idempotencia
        where clave = $1 and id_auth = $2 and ruta = $3`, [key, authId, route])).rows[0];
    return row ? { key, authId, route, bodyHash: row.hash_cuerpo, status: row.codigo_http, response: row.respuesta, expiresAt: row.expira } : null;
  }

  async save(r: IdempotentRecord, tx: Transaction): Promise<void> {
    // Una clave vencida se reemplaza; una vigente choca con la PK y la petición que llegó segunda devuelve la primera.
    await this.query(tx, 'delete from interno.idempotencia where clave = $1 and id_auth = $2 and ruta = $3 and expira <= now()',
      [r.key, r.authId, r.route]);
    await this.query(tx,
      `insert into interno.idempotencia (clave, id_auth, ruta, hash_cuerpo, respuesta, codigo_http, expira)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [r.key, r.authId, r.route, r.bodyHash, JSON.stringify(r.response), r.status, r.expiresAt],
      { perConstraint: { pk_idempotencia: () => new Conflict('La misma petición ya está en curso', 'idempotency_in_progress') } });
  }
}
