import type { ActorContext } from '../../domain/identity/actor.js';
import type { OutboxEvent } from '../../domain/audit/repositories/outbox.js';
import type { AuditLogEntry } from '../../domain/audit/repositories/audit-log-queries.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
export type { OutboxEvent };

/** Un evento de auditoría: quién hizo qué sobre qué entidad. */
export interface AuditEvent {
  actor: ActorContext;
  action: string;
  entity: string;
  entityId?: string | null;
  /**
   * Detalle para el log de auditoría (por ejemplo, el motivo de una reasignación, CP4.4). La bitácora no tiene columna
   * para él: solo llega al log estructurado. Nunca datos sensibles.
   */
  detail?: Record<string, string>;
}

/**
 * Contrato del módulo audit (D-24): si el actor es administrador, el evento va a `bitacora_auditoria` dentro de la
 * transacción que se pase; si no, al log estructurado con `tipo: "auditoria"`.
 */
export type RecordAudit = (event: AuditEvent, tx?: Transaccion) => Promise<void>;

export type { AuditLogEntry } from '../../domain/audit/repositories/audit-log-queries.js';

/** Consulta de la bitácora (CP6.5, solo superadmin), paginada y filtrada. */
export interface AuditLogService {
  list(actor: ActorContext, q: { from?: Date; to?: Date; adminId?: string; action?: string; page?: number; limit?: number }): Promise<{ items: AuditLogEntry[]; page: number; limit: number; total: number }>;
}

/** Encola un evento en la outbox dentro de la transacción del negocio; lo publica el worker (CP7.2). */
export type EnqueueEvent = (event: OutboxEvent, tx: Transaccion) => Promise<void>;
