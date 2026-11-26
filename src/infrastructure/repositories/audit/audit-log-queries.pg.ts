import type { Pool } from 'pg';
import type { AuditLogEntry, AuditLogQueries } from '../../../domain/audit/repositories/audit-log-queries.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Consulta de la bitácora para el superadmin (módulo audit, §5.3): solo lectura. */
export const MANDATO: Mandato = 'L';

export class AuditLogQueriesPg extends RepositorioPg implements AuditLogQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(filter: { from?: Date; to?: Date; adminId?: string; action?: string }, page: { limit: number; offset: number }): Promise<{ items: AuditLogEntry[]; total: number }> {
    const where = `where ($1::timestamptz is null or b.fecha_creacion >= $1::timestamptz)
                     and ($2::timestamptz is null or b.fecha_creacion < $2::timestamptz)
                     and ($3::uuid is null or b.id_administrador = $3::uuid)
                     and ($4::text is null or b.accion = $4::text)`;
    const params = [filter.from ?? null, filter.to ?? null, filter.adminId ?? null, filter.action ?? null];
    const [rows, count] = await Promise.all([
      this.consultar<{
        id_bitacora: string; id_administrador: string; nombre: string; accion: string; entidad_afectada: string; id_entidad_afectada: string | null; fecha_creacion: Date;
      }>(undefined,
        `select b.id_bitacora, b.id_administrador, a.nombres || ' ' || a.apellidos as nombre, b.accion, b.entidad_afectada, b.id_entidad_afectada, b.fecha_creacion
           from public.bitacora_auditoria b join public.administrador a on a.id_administrador = b.id_administrador
          ${where}
          order by b.fecha_creacion desc, b.id_bitacora
          limit $5 offset $6`, [...params, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined, `select count(*)::int as n from public.bitacora_auditoria b ${where}`, params),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((r) => ({
        entryId: r.id_bitacora, adminId: r.id_administrador, adminName: r.nombre, action: r.accion, entity: r.entidad_afectada,
        entityId: r.id_entidad_afectada, createdAt: r.fecha_creacion,
      })),
    };
  }
}
