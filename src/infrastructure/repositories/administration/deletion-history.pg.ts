import type { Pool } from 'pg';
import type { DeletableEntity } from '../../../domain/administration/deletion-policy.js';
import type { DeletionHistory } from '../../../domain/administration/repositories/deletion-history.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Solo lectura: cruza tablas de otros módulos para decidir si un registro se borra (BACKEND-3 §3.6, §5.3 regla 3). */
export const MANDATE: Mandate = 'L';

/**
 * Una sentencia fija por entidad (sin texto armado con datos): devuelve en `tablas` las tablas de
 * `DELETION_RULES[entidad].history` que tienen al menos una fila que apunta al registro `$1`.
 */
const DEPENDENTS_SQL: Record<DeletableEntity, string> = {
  empresa: `select array_remove(array[
              case when exists (select 1 from public.reserva where id_empresa = $1) then 'reserva' end,
              case when exists (select 1 from public.cupo where id_empresa = $1) then 'cupo' end,
              case when exists (select 1 from public.verificacion_empresa where id_empresa = $1) then 'verificacion_empresa' end,
              case when exists (select 1 from public.ajuste_financiero where id_empresa = $1) then 'ajuste_financiero' end
            ], null) as tablas`,
  sector: `select array_remove(array[
             case when exists (select 1 from public.zona_empresa where id_sector = $1) then 'zona_empresa' end,
             case when exists (select 1 from public.direccion where id_sector = $1) then 'direccion' end
           ], null) as tablas`,
};

export class DeletionHistoryPg extends PgRepository implements DeletionHistory {
  constructor(pool: Pool) {
    super(pool);
  }

  async dependents(entity: DeletableEntity, id: string, tx?: Transaction): Promise<string[]> {
    const r = await this.query<{ tablas: string[] }>(tx, DEPENDENTS_SQL[entity], [id]);
    return r.rows[0]?.tablas ?? [];
  }
}
