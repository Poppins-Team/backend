import type { Pool, QueryResult, QueryResultRow } from 'pg';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import { clientOf } from '../db/unit-of-work.pg.js';
import { translatePgError, type PgTranslations } from '../db/pg-errors.js';

/**
 * Base de los repositorios `*.pg.ts`. Toda consulta pasa por `query`, que:
 * - usa la conexión de la transacción si se recibe una (`tx`), o el pool si no;
 * - exige SQL con parámetros (`$1`, `$2`…): los valores van siempre en `values`, nunca concatenados (RS-09);
 * - traduce los errores de PostgreSQL a errores tipados.
 *
 * Cada repositorio declara además su mandato con `export const MANDATO: Mandato = 'LE' | 'I' | 'L'` (§5.3).
 */
export abstract class PgRepository {
  protected constructor(protected readonly pool: Pool) {}

  protected async query<F extends QueryResultRow = QueryResultRow>(
    tx: Transaction | undefined,
    sql: string,
    values: readonly unknown[] = [],
    translations?: PgTranslations,
  ): Promise<QueryResult<F>> {
    const runner = tx ? clientOf(tx) : this.pool;
    try {
      return await runner.query<F>(sql, values as unknown[]);
    } catch (e) {
      throw translatePgError(e, translations);
    }
  }
}
