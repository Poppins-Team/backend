import type { Pool } from 'pg';
import type { AuditLogEntry, AuditLogFilter, AuditLogQueries } from '../../../domain/audit/repositories/audit-log-queries.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Consulta de la bitácora para el superadmin (módulo audit, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

export class AuditLogQueriesPg extends PgRepository implements AuditLogQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(filter: AuditLogFilter, page: { limit: number; offset: number }): Promise<{ items: AuditLogEntry[]; total: number }> {
    const where = `where ($1::timestamptz is null or b.fecha_creacion >= $1::timestamptz)
                     and ($2::timestamptz is null or b.fecha_creacion < $2::timestamptz)
                     and ($3::uuid is null or b.id_administrador = $3::uuid)
                     and ($4::text is null or b.accion = $4::text)
                     and ($5::text is null or b.entidad_afectada = $5::text)
                     and ($6::uuid is null or b.id_entidad_afectada = $6::uuid)`;
    const params = [filter.from ?? null, filter.to ?? null, filter.adminId ?? null, filter.action ?? null, filter.entity ?? null, filter.entityId ?? null];
    const order = orderClause({ createdAt: 'b.fecha_creacion' }, filter.sort, filter.direction, 'b.fecha_creacion desc, b.id_bitacora', 'b.id_bitacora');
    const [rows, count] = await Promise.all([
      this.query<{
        id_bitacora: string; id_administrador: string; nombre: string; accion: string; entidad_afectada: string; id_entidad_afectada: string | null; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null; fecha_creacion: Date;
      }>(undefined,
        `select b.id_bitacora, b.id_administrador, a.nombres || ' ' || a.apellidos as nombre, b.accion, b.entidad_afectada, b.id_entidad_afectada, b.valor_anterior, b.valor_nuevo, b.motivo, b.fecha_creacion
           from public.bitacora_auditoria b join public.administrador a on a.id_administrador = b.id_administrador
          ${where}
          order by ${order}
          limit $7 offset $8`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.bitacora_auditoria b ${where}`, params),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((r) => ({
        entryId: r.id_bitacora, adminId: r.id_administrador, adminName: r.nombre, action: r.accion, entity: r.entidad_afectada,
        entityId: r.id_entidad_afectada, previousValue: r.valor_anterior, newValue: r.valor_nuevo, reason: r.motivo, createdAt: r.fecha_creacion,
      })),
    };
  }
}
