import type { Pool } from 'pg';
import type { ComponentProbe } from '../../domain/health/ports.js';

/** Comprueba que la base de datos responde a través del pool (con TLS verificado). */
export class DatabaseProbe implements ComponentProbe {
  readonly name = 'base_datos';

  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async check(): Promise<boolean> {
    const r = await this.pool.query<{ ok: number }>('select 1 as ok');
    return r.rows[0]?.ok === 1;
  }
}
