import type { Pool } from 'pg';
import type { AuditLog, AuditLogEntry } from '../../../domain/audit/repositories/audit-log.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Bitácora: solo inserción (RS-21). poppins_api no tiene UPDATE ni DELETE sobre la tabla. */
export const MANDATO: Mandato = 'I';

export class AuditLogPg extends RepositorioPg implements AuditLog {
  constructor(pool: Pool) {
    super(pool);
  }

  async insert(entry: AuditLogEntry, tx?: Transaccion): Promise<void> {
    await this.consultar(tx,
      `insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada, id_entidad_afectada)
       values ($1, $2, $3, $4)`,
      [entry.adminId, entry.action, entry.entity, entry.entityId ?? null]);
  }
}
