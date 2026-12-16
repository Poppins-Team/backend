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
  /** M-021: el motivo del administrador; nulo en las acciones que no lo piden. */
  reason: string | null;
  createdAt: Date;
  label: string | null;
}

/** Lectura de la bitácora (módulo audit, mandato **L**, CP6.5). La bitácora es de solo inserción (RS-21). */
export interface AuditLogFilter {
  from?: Date;
  to?: Date;
  adminId?: string;
  action?: string;
  /** B3: la entidad afectada (por ejemplo `categoria_servicio`) y el id del registro: el historial de un registro. */
  entity?: string;
  entityId?: string;
  sort?: 'createdAt';
  direction?: 'asc' | 'desc';
}

export interface AuditLogQueries {
  list(filter: AuditLogFilter, page: { limit: number; offset: number }): Promise<{ items: AuditLogEntry[]; total: number }>;
}
