import type { ActorContext } from '../../domain/identity/actor.js';
import type { OutboxEvent, RequeueOutcome } from '../../domain/audit/repositories/outbox.js';
import type { AuditLogEntry, AuditLogFilter } from '../../domain/audit/repositories/audit-log-queries.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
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
  /** M-010: el valor antes y después de un cambio de configuración; va a la bitácora. Nunca datos sensibles. */
  previousValue?: string | null;
  newValue?: string | null;
  /** M-021 (BACKEND-3, §3.4): el motivo que escribió el administrador; va a la columna `motivo` de la bitácora. */
  reason?: string;
}

/**
 * Contrato del módulo audit (D-24): si el actor es administrador, el evento va a `bitacora_auditoria` dentro de la
 * transacción que se pase; si no, al log estructurado con `tipo: "auditoria"`.
 */
export type RecordAudit = (event: AuditEvent, tx?: Transaction) => Promise<void>;

export type { AuditLogEntry } from '../../domain/audit/repositories/audit-log-queries.js';

/** Consulta de la bitácora (CP6.5, solo superadmin), paginada y filtrada. */
export interface AuditLogService {
  list(actor: ActorContext, q: AuditLogFilter & { page?: number; limit?: number }): Promise<{ items: AuditLogEntry[]; page: number; limit: number; total: number }>;
}

/** Un evento de la outbox tal como lo reciben los manejadores del worker (CP7.2). */
export interface WorkerEvent {
  eventId: string;
  eventType: string;
  aggregate: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/** Un manejador del worker (publicar en tiempo real, reembolsar, notificar). Lanza si debe reintentarse. */
export type EventHandler = (event: WorkerEvent) => Promise<void>;

/** Procesador de la outbox (CP7.2). `onlyIds` limita el lote a esos eventos (pruebas sobre la base compartida). */
export interface OutboxProcessor {
  processBatch(onlyIds?: readonly string[]): Promise<{ published: number; retried: number; failed: number }>;
}

/** Encola un evento en la outbox dentro de la transacción del negocio; lo publica el worker (CP7.2). */
export type EnqueueEvent = (event: OutboxEvent, tx: Transaction) => Promise<void>;

/** Vuelve a encolar un evento agotado (BE-017). */
export type RequeueEvent = (eventId: string, eventType: string, tx: Transaction) => Promise<RequeueOutcome>;
