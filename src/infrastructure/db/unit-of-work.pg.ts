import type { Pool, PoolClient } from 'pg';
import type {
  IsolationLevel,
  TransactionOptions,
  Transaction,
  UnitOfWork,
} from '../../domain/common/unit-of-work.js';
import { isRetryable, translatePgError } from './pg-errors.js';

/** Transacción de pg: guarda el cliente para que los repositorios de la misma unidad compartan la conexión. */
export class PgTransaction implements Transaction {
  readonly type = 'transaction' as const;
  constructor(readonly client: PoolClient) {}
}

/** Cliente de la transacción. Falla si alguien pasa una transacción que no salió de esta unidad. */
export function clientOf(tx: Transaction): PoolClient {
  if (!(tx instanceof PgTransaction)) throw new Error('Transacción desconocida: no la creó UnidadDeTrabajoPg');
  return tx.client;
}

/** Lista blanca: el nivel nunca se interpola desde la entrada. */
const STATEMENT_BEGIN: Record<IsolationLevel, string> = {
  'read committed': 'begin isolation level read committed',
  'repeatable read': 'begin isolation level repeatable read',
  serializable: 'begin isolation level serializable',
};

export interface UnitOfWorkOptions {
  defaultIsolation?: IsolationLevel;
  /** Reintentos ante conflicto de serialización o interbloqueo. Máximo 2 (CP1.3). */
  retries?: number;
}

export class PgUnitOfWork implements UnitOfWork {
  private readonly isolation: IsolationLevel;
  private readonly retries: number;

  constructor(
    private readonly pool: Pick<Pool, 'connect'>,
    options: UnitOfWorkOptions = {},
  ) {
    this.isolation = options.defaultIsolation ?? 'read committed';
    this.retries = Math.min(Math.max(options.retries ?? 2, 0), 2);
  }

  async run<T>(work: (tx: Transaction) => Promise<T>, options: TransactionOptions = {}): Promise<T> {
    const level = options.isolation ?? this.isolation;
    for (let attempt = 0; ; attempt++) {
      let client: PoolClient;
      try {
        client = await this.pool.connect();
      } catch (e) {
        throw translatePgError(e);
      }
      let brokenClient = false;
      try {
        await client.query(STATEMENT_BEGIN[level]);
        const result = await work(new PgTransaction(client));
        await client.query('commit');
        return result;
      } catch (e) {
        try {
          await client.query('rollback');
        } catch {
          // Si ni el rollback funciona, la conexión está rota: se descarta en lugar de devolverla al pool.
          brokenClient = true;
        }
        if (isRetryable(e) && attempt < this.retries) continue;
        throw translatePgError(e);
      } finally {
        client.release(brokenClient);
      }
    }
  }
}
