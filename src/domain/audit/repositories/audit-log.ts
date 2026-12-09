import type { Transaction } from '../../common/unit-of-work.js';

/** Fila de `bitacora_auditoria` (RS-21). Solo registra acciones de administradores (D-24). */
export interface AuditLogEntry {
  adminId: string;
  action: string;
  entity: string;
  entityId?: string | null;
  /** M-010: valor de configuración antes y después del cambio. Nunca datos personales ni secretos. */
  previousValue?: string | null;
  newValue?: string | null;
  /** M-021: el motivo del administrador (5 a 500 caracteres). */
  reason?: string;
}

/** Bitácora (módulo audit), mandato **I**: solo inserción. */
export interface AuditLog {
  insert(entry: AuditLogEntry, tx?: Transaction): Promise<void>;
}
