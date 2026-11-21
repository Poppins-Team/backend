import type { Pool, QueryResult, QueryResultRow } from 'pg';
import type { Transaccion } from '../../dominio/comun/unidad-de-trabajo.js';
import { clienteDe } from '../bd/unidad-de-trabajo.pg.js';
import { traducirErrorPg, type TraduccionesPg } from '../bd/errores-pg.js';

/**
 * Base de los repositorios `*.pg.ts`. Toda consulta pasa por `consultar`, que:
 * - usa la conexión de la transacción si se recibe una (`tx`), o el pool si no;
 * - exige SQL con parámetros (`$1`, `$2`…): los valores van siempre en `valores`, nunca concatenados (RS-09);
 * - traduce los errores de PostgreSQL a errores tipados.
 *
 * Cada repositorio declara además su mandato con `export const MANDATO: Mandato = 'LE' | 'I' | 'L'` (§5.3).
 */
export abstract class RepositorioPg {
  protected constructor(protected readonly pool: Pool) {}

  protected async consultar<F extends QueryResultRow = QueryResultRow>(
    tx: Transaccion | undefined,
    sql: string,
    valores: readonly unknown[] = [],
    traducciones?: TraduccionesPg,
  ): Promise<QueryResult<F>> {
    const ejecutor = tx ? clienteDe(tx) : this.pool;
    try {
      return await ejecutor.query<F>(sql, valores as unknown[]);
    } catch (e) {
      throw traducirErrorPg(e, traducciones);
    }
  }
}
