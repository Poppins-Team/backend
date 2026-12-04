export interface AuditLogEntry {
  entryId: string;
  adminId: string;
  adminName: string;
  action: string;
  entity: string;
  entityId: string | null;
  /** M-010: nulos si la acción no cambia un valor. */
  previousValue: string | null;
  newValue: string | null;
  createdAt: Date;
}

/** Lectura de la bitácora (módulo audit, mandato **L**, CP6.5). La bitácora es de solo inserción (RS-21). */
export interface AuditLogQueries {
  list(filter: { from?: Date; to?: Date; adminId?: string; action?: string }, page: { limit: number; offset: number }): Promise<{ items: AuditLogEntry[]; total: number }>;
}
