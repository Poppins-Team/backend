import type { AuditLog } from '../../domain/audit/repositories/audit-log.js';
import type { Logger } from '../../shared/log.js';
import type { RecordAudit } from './contract.js';

/** Bitácora para administradores y log de auditoría para el resto (D-24). Nunca registra datos sensibles. */
export function createRecordAudit(deps: { auditLog: AuditLog; logger: Logger }): RecordAudit {
  return async (event, tx) => {
    if (event.actor.role === 'administrador') {
      await deps.auditLog.insert({
        adminId: event.actor.profileId, action: event.action, entity: event.entity, entityId: event.entityId ?? null,
        ...(event.previousValue !== undefined ? { previousValue: event.previousValue } : {}),
        ...(event.newValue !== undefined ? { newValue: event.newValue } : {}),
        ...(event.reason !== undefined ? { reason: event.reason } : {}),
      }, tx);
      // La bitácora no tiene columna para el detalle (por ejemplo, el motivo de una suspensión): va al log (D-24).
      if (event.detail) {
        deps.logger.info({
          type: 'audit', action: event.action, entity: event.entity, entityId: event.entityId ?? null,
          actor: { role: 'administrador', profileId: event.actor.profileId }, detail: event.detail,
        }, 'audit detail');
      }
      return;
    }
    deps.logger.info({
      type: 'audit', action: event.action, entity: event.entity, entityId: event.entityId ?? null,
      actor: { role: event.actor.role, profileId: event.actor.profileId },
      ...(event.detail ? { detail: event.detail } : {}),
    }, 'audit event');
  };
}
