import type { Pool, PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { Conflicto, ErrorValidacion } from '../../../src/compartido/errores.js';
import { clienteDe, UnidadDeTrabajoPg } from '../../../src/infraestructura/bd/unidad-de-trabajo.pg.js';

/** Pool falso que registra las sentencias de control y cuántas conexiones se pidieron. */
function poolFalso() {
  const sentencias: string[] = [];
  let conexiones = 0;
  let liberadas = 0;
  const cliente = {
    query: async (sql: string) => {
      sentencias.push(sql);
      return { rows: [] };
    },
    release: () => {
      liberadas++;
    },
  } as unknown as PoolClient;
  const pool = {
    connect: async () => {
      conexiones++;
      return cliente;
    },
  } as unknown as Pick<Pool, 'connect'>;
  return { pool, sentencias, conexiones: () => conexiones, liberadas: () => liberadas };
}

const errorSerializacion = () => Object.assign(new Error('could not serialize access'), { code: '40001' });

describe('unidad de trabajo', () => {
  it('PR-13-005 · un trabajo exitoso hace begin y commit con el nivel pedido y libera la conexión [RS-13]', async () => {
    const f = poolFalso();
    const uow = new UnidadDeTrabajoPg(f.pool);
    const r = await uow.ejecutar(async (tx) => {
      expect(clienteDe(tx)).toBeDefined();
      return 42;
    }, { aislamiento: 'serializable' });
    expect(r).toBe(42);
    expect(f.sentencias).toEqual(['begin isolation level serializable', 'commit']);
    expect(f.liberadas()).toBe(1);
  });

  it('PR-13-006 · un error hace rollback, no se reintenta y llega traducido [RS-13]', async () => {
    const f = poolFalso();
    const uow = new UnidadDeTrabajoPg(f.pool);
    await expect(
      uow.ejecutar(async () => {
        throw Object.assign(new Error('null value'), { code: '23502' });
      }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    expect(f.sentencias).toEqual(['begin isolation level read committed', 'rollback']);
    expect(f.conexiones()).toBe(1);
  });

  it('PR-13-007 · ante serialización o interbloqueo reintenta como máximo 2 veces y después responde 409 [RS-13]', async () => {
    const f = poolFalso();
    const uow = new UnidadDeTrabajoPg(f.pool);
    let intentos = 0;
    const ok = await uow.ejecutar(async () => {
      intentos++;
      if (intentos < 3) throw intentos === 1 ? errorSerializacion() : Object.assign(new Error('deadlock'), { code: '40P01' });
      return 'listo';
    });
    expect(ok).toBe('listo');
    expect(intentos).toBe(3);

    let siempre = 0;
    await expect(
      uow.ejecutar(async () => {
        siempre++;
        throw errorSerializacion();
      }),
    ).rejects.toBeInstanceOf(Conflicto);
    expect(siempre).toBe(3);
    expect(f.liberadas()).toBe(f.conexiones());
  });

  it('PR-13-008 · una transacción ajena a la unidad es rechazada por clienteDe [A1]', () => {
    expect(() => clienteDe({ tipo: 'transaccion' })).toThrow(/Transacción desconocida/);
  });
});
