import type { Pool, PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { Conflict, ValidationError } from '../../../src/shared/errors.js';
import { clientOf, PgUnitOfWork } from '../../../src/infrastructure/db/unit-of-work.pg.js';

/** Pool falso que registra las sentencias de control y cuántas conexiones se pidieron. */
function fakePool() {
  const statements: string[] = [];
  let connections = 0;
  let released = 0;
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      return { rows: [] };
    },
    release: () => {
      released++;
    },
  } as unknown as PoolClient;
  const pool = {
    connect: async () => {
      connections++;
      return client;
    },
  } as unknown as Pick<Pool, 'connect'>;
  return { pool, sentencias: statements, conexiones: () => connections, liberadas: () => released };
}

const serializationError = () => Object.assign(new Error('could not serialize access'), { code: '40001' });

describe('unidad de trabajo', () => {
  it('PR-13-005 · un trabajo exitoso hace begin y commit con el nivel pedido y libera la conexión [RS-13]', async () => {
    const f = fakePool();
    const uow = new PgUnitOfWork(f.pool);
    const r = await uow.run(async (tx) => {
      expect(clientOf(tx)).toBeDefined();
      return 42;
    }, { isolation: 'serializable' });
    expect(r).toBe(42);
    expect(f.sentencias).toEqual(['begin isolation level serializable', 'commit']);
    expect(f.liberadas()).toBe(1);
  });

  it('PR-13-006 · un error hace rollback, no se reintenta y llega traducido [RS-13]', async () => {
    const f = fakePool();
    const uow = new PgUnitOfWork(f.pool);
    await expect(
      uow.run(async () => {
        throw Object.assign(new Error('null value'), { code: '23502' });
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(f.sentencias).toEqual(['begin isolation level read committed', 'rollback']);
    expect(f.conexiones()).toBe(1);
  });

  it('PR-13-007 · ante serialización o interbloqueo reintenta como máximo 2 veces y después responde 409 [RS-13]', async () => {
    const f = fakePool();
    const uow = new PgUnitOfWork(f.pool);
    let attempts = 0;
    const ok = await uow.run(async () => {
      attempts++;
      if (attempts < 3) throw attempts === 1 ? serializationError() : Object.assign(new Error('deadlock'), { code: '40P01' });
      return 'listo';
    });
    expect(ok).toBe('listo');
    expect(attempts).toBe(3);

    let always = 0;
    await expect(
      uow.run(async () => {
        always++;
        throw serializationError();
      }),
    ).rejects.toBeInstanceOf(Conflict);
    expect(always).toBe(3);
    expect(f.liberadas()).toBe(f.conexiones());
  });

  it('PR-13-008 · una transacción ajena a la unidad es rechazada por clienteDe [A1]', () => {
    expect(() => clientOf({ type: 'transaction' })).toThrow(/Transacción desconocida/);
  });
});
