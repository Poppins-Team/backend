import type { ActorContext } from '../../domain/identity/actor.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';

/** Un evento de auditoría: quién hizo qué sobre qué entidad. */
export interface AuditEvent {
  actor: ActorContext;
  action: string;
  entity: string;
  entityId?: string | null;
}

/**
 * Contrato del módulo audit (D-24): si el actor es administrador, el evento va a `bitacora_auditoria` dentro de la
 * transacción que se pase; si no, al log estructurado con `tipo: "auditoria"`.
 */
export type RecordAudit = (event: AuditEvent, tx?: Transaccion) => Promise<void>;
