import type { Pool } from 'pg';
import type { SimulatedGatewayState, SimulatedTransaction } from '../../../domain/payments/repositories/simulated-gateway-state.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Estado de la pasarela simulada (`interno.pasarela_simulada`, M-011): una fila por cobro y por token. */
export const MANDATE: Mandate = 'LE';

export class SimulatedGatewayStatePg extends PgRepository implements SimulatedGatewayState {
  constructor(pool: Pool) {
    super(pool);
  }

  async findTransaction(reference: string): Promise<SimulatedTransaction | null> {
    const r = await this.query<{ datos: SimulatedTransaction }>(undefined,
      "select datos from interno.pasarela_simulada where tipo = 'transaccion' and clave = $1", [reference]);
    return r.rows[0]?.datos ?? null;
  }

  async saveTransaction(reference: string, transaction: SimulatedTransaction): Promise<void> {
    await this.query(undefined,
      `insert into interno.pasarela_simulada (tipo, clave, datos) values ('transaccion', $1, $2::jsonb)
       on conflict (tipo, clave) do update set datos = excluded.datos, fecha_actualizacion = now()`,
      [reference, JSON.stringify(transaction)]);
  }

  async findToken(token: string): Promise<string | null> {
    const r = await this.query<{ ultimos: string }>(undefined,
      "select datos ->> 'ultimosDigitos' as ultimos from interno.pasarela_simulada where tipo = 'token' and clave = $1", [token]);
    return r.rows[0]?.ultimos ?? null;
  }

  async saveToken(token: string, lastDigits: string): Promise<void> {
    await this.query(undefined,
      `insert into interno.pasarela_simulada (tipo, clave, datos) values ('token', $1, $2::jsonb)
       on conflict (tipo, clave) do update set datos = excluded.datos, fecha_actualizacion = now()`,
      [token, JSON.stringify({ ultimosDigitos: lastDigits })]);
  }
}
