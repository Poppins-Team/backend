import type { Pool, PoolClient } from 'pg';
import type {
  NivelAislamiento,
  OpcionesTransaccion,
  Transaccion,
  UnidadDeTrabajo,
} from '../../dominio/comun/unidad-de-trabajo.js';
import { esReintentable, traducirErrorPg } from './errores-pg.js';

/** Transacción de pg: guarda el cliente para que los repositorios de la misma unidad compartan la conexión. */
export class TransaccionPg implements Transaccion {
  readonly tipo = 'transaccion' as const;
  constructor(readonly cliente: PoolClient) {}
}

/** Cliente de la transacción. Falla si alguien pasa una transacción que no salió de esta unidad. */
export function clienteDe(tx: Transaccion): PoolClient {
  if (!(tx instanceof TransaccionPg)) throw new Error('Transacción desconocida: no la creó UnidadDeTrabajoPg');
  return tx.cliente;
}

/** Lista blanca: el nivel nunca se interpola desde la entrada. */
const SENTENCIA_BEGIN: Record<NivelAislamiento, string> = {
  'read committed': 'begin isolation level read committed',
  'repeatable read': 'begin isolation level repeatable read',
  serializable: 'begin isolation level serializable',
};

export interface OpcionesUnidadDeTrabajo {
  aislamientoPorDefecto?: NivelAislamiento;
  /** Reintentos ante conflicto de serialización o interbloqueo. Máximo 2 (CP1.3). */
  reintentos?: number;
}

export class UnidadDeTrabajoPg implements UnidadDeTrabajo {
  private readonly aislamiento: NivelAislamiento;
  private readonly reintentos: number;

  constructor(
    private readonly pool: Pick<Pool, 'connect'>,
    opciones: OpcionesUnidadDeTrabajo = {},
  ) {
    this.aislamiento = opciones.aislamientoPorDefecto ?? 'read committed';
    this.reintentos = Math.min(Math.max(opciones.reintentos ?? 2, 0), 2);
  }

  async ejecutar<T>(trabajo: (tx: Transaccion) => Promise<T>, opciones: OpcionesTransaccion = {}): Promise<T> {
    const nivel = opciones.aislamiento ?? this.aislamiento;
    for (let intento = 0; ; intento++) {
      let cliente: PoolClient;
      try {
        cliente = await this.pool.connect();
      } catch (e) {
        throw traducirErrorPg(e);
      }
      let clienteRoto = false;
      try {
        await cliente.query(SENTENCIA_BEGIN[nivel]);
        const resultado = await trabajo(new TransaccionPg(cliente));
        await cliente.query('commit');
        return resultado;
      } catch (e) {
        try {
          await cliente.query('rollback');
        } catch {
          // Si ni el rollback funciona, la conexión está rota: se descarta en lugar de devolverla al pool.
          clienteRoto = true;
        }
        if (esReintentable(e) && intento < this.reintentos) continue;
        throw traducirErrorPg(e);
      } finally {
        cliente.release(clienteRoto);
      }
    }
  }
}
