import type { Pool } from 'pg';
import type { SondaComponente } from '../../dominio/salud/puertos.js';

/** Comprueba que la base de datos responde a través del pool (con TLS verificado). */
export class SondaBaseDatos implements SondaComponente {
  readonly nombre = 'base_datos';

  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async comprobar(): Promise<boolean> {
    const r = await this.pool.query<{ ok: number }>('select 1 as ok');
    return r.rows[0]?.ok === 1;
  }
}
