import type { Pool } from 'pg';
import type { AuditLogEntry, AuditLogFilter, AuditLogQueries } from '../../../domain/audit/repositories/audit-log-queries.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Consulta de la bitácora para el superadmin (módulo audit, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

/** Marca de las cuentas anonimizadas (borrado de cuenta): su nombre nunca se devuelve. */

/**
 * BE-016: nombre legible del registro afectado, por tipo de entidad. Mapa fijo: el nombre de la tabla nunca sale del dato de la base.
 * `personal`: cuentas de personas; si la cuenta fue anonimizada la etiqueta es null y, si la fila ya no existe, no se usa el respaldo
 * de la bitácora (no se revelan datos de una cuenta eliminada).
 */
const ANONYMIZED = "correo like 'eliminado+%@poppins.invalid'";
const person = (table: string, id: string) =>
  `select ${id} as id, case when ${ANONYMIZED} then null else nombres || ' ' || apellidos end as label from public.${table} where ${id} = any($1::uuid[])`;
const ENTITY_LABELS: Readonly<Record<string, { sql: string; personal: boolean }>> = {
  empresa: { sql: 'select id_empresa as id, nombre_comercial as label from public.empresa where id_empresa = any($1::uuid[])', personal: false },
  reserva: { sql: 'select id_reserva as id, codigo_reserva as label from public.reserva where id_reserva = any($1::uuid[])', personal: false },
  ticket_soporte: { sql: 'select id_ticket as id, codigo_ticket as label from public.ticket_soporte where id_ticket = any($1::uuid[])', personal: false },
  sector: { sql: 'select id_sector as id, nombre as label from public.sector where id_sector = any($1::uuid[])', personal: false },
  categoria_servicio: { sql: 'select id_categoria as id, nombre as label from public.categoria_servicio where id_categoria = any($1::uuid[])', personal: false },
  usuario: { sql: person('usuario', 'id_usuario'), personal: true },
  personal: { sql: person('personal', 'id_personal'), personal: true },
  administrador: { sql: person('administrador', 'id_administrador'), personal: true },
  responsable_empresa: { sql: person('responsable_empresa', 'id_responsable'), personal: true },
};

/** Claves, en orden, donde la bitácora guarda el nombre de un registro no personal (se mira primero el valor nuevo y luego el anterior). */
const FALLBACK_KEYS = ['nombreComercial', 'nombre', 'codigo', 'codigoReserva', 'codigoTicket'] as const;
function labelFromSnapshot(...snapshots: Array<string | null>): string | null {
  for (const raw of snapshots) {
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object') continue;
      for (const key of FALLBACK_KEYS) {
        const value = (parsed as Record<string, unknown>)[key];
        if (typeof value === 'string' && value.trim() !== '') return value;
      }
    } catch {
      // Texto que no es JSON: no sirve como nombre.
    }
  }
  return null;
}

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
    const labels = await this.labels(rows.rows);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((r) => ({
        entryId: r.id_bitacora, adminId: r.id_administrador, adminName: r.nombre, action: r.accion, entity: r.entidad_afectada,
        entityId: r.id_entidad_afectada, previousValue: r.valor_anterior, newValue: r.valor_nuevo, reason: r.motivo, createdAt: r.fecha_creacion,
        label: this.labelOf(r, labels),
      })),
    };
  }

  /** Una sola consulta por tipo de entidad presente en la página (nunca una por entrada). */
  private async labels(rows: Array<{ entidad_afectada: string; id_entidad_afectada: string | null }>): Promise<Map<string, string | null>> {
    const idsByEntity = new Map<string, Set<string>>();
    for (const r of rows) {
      if (r.id_entidad_afectada && ENTITY_LABELS[r.entidad_afectada]) {
        const ids = idsByEntity.get(r.entidad_afectada) ?? new Set<string>();
        ids.add(r.id_entidad_afectada);
        idsByEntity.set(r.entidad_afectada, ids);
      }
    }
    const found = new Map<string, string | null>();
    await Promise.all([...idsByEntity].map(async ([entity, ids]) => {
      const result = await this.query<{ id: string; label: string | null }>(undefined, ENTITY_LABELS[entity]!.sql, [[...ids]]);
      for (const row of result.rows) found.set(`${entity}:${row.id}`, row.label);
    }));
    return found;
  }

  private labelOf(
    r: { entidad_afectada: string; id_entidad_afectada: string | null; valor_anterior: string | null; valor_nuevo: string | null },
    found: Map<string, string | null>,
  ): string | null {
    const entity = ENTITY_LABELS[r.entidad_afectada];
    if (!entity || !r.id_entidad_afectada) return null;
    const key = `${r.entidad_afectada}:${r.id_entidad_afectada}`;
    if (found.has(key)) return found.get(key) ?? null;
    // La fila ya no existe: solo las entidades no personales usan el respaldo guardado en la propia entrada.
    return entity.personal ? null : labelFromSnapshot(r.valor_nuevo, r.valor_anterior);
  }
}
