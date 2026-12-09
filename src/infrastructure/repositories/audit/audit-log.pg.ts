import type { Pool } from 'pg';
import type { AuditLog, AuditLogEntry } from '../../../domain/audit/repositories/audit-log.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Bitácora: solo inserción (RS-21). poppins_api no tiene UPDATE ni DELETE sobre la tabla. */
export const MANDATE: Mandate = 'I';

export class AuditLogPg extends PgRepository implements AuditLog {
  constructor(pool: Pool) {
    super(pool);
  }

  async insert(entry: AuditLogEntry, tx?: Transaction): Promise<void> {
    // Con motivo (M-021, BACKEND-3) se guardan también los valores; las acciones sin motivo no usan la columna nueva.
    if (entry.reason !== undefined) {
      await this.query(tx,
        `insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada, id_entidad_afectada, valor_anterior, valor_nuevo, motivo)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [entry.adminId, entry.action, entry.entity, entry.entityId ?? null, entry.previousValue ?? null, entry.newValue ?? null, entry.reason]);
      return;
    }
    // Con valores (M-010) se usa la sentencia que los guarda; sin ellos, la de siempre.
    if (entry.previousValue !== undefined || entry.newValue !== undefined) {
      await this.query(tx,
        `insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada, id_entidad_afectada, valor_anterior, valor_nuevo)
         values ($1, $2, $3, $4, $5, $6)`,
        [entry.adminId, entry.action, entry.entity, entry.entityId ?? null, entry.previousValue ?? null, entry.newValue ?? null]);
      return;
    }
    await this.query(tx,
      `insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada, id_entidad_afectada)
       values ($1, $2, $3, $4)`,
      [entry.adminId, entry.action, entry.entity, entry.entityId ?? null]);
  }
}
