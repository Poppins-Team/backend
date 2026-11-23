import type { AuditLog } from '../../domain/audit/repositories/audit-log.js';
import type { Logger } from '../../shared/log.js';
import type { RecordAudit } from './contract.js';

/** Bitácora para administradores y log de auditoría para el resto (D-24). Nunca registra datos sensibles. */
export function createRecordAudit(deps: { auditLog: AuditLog; logger: Logger }): RecordAudit {
  return async (event, tx) => {
    if (event.actor.role === 'administrador') {
      await deps.auditLog.insert({
        adminId: event.actor.profileId, action: event.action, entity: event.entity, entityId: event.entityId ?? null,
      }, tx);
      // La bitácora no tiene columna para el detalle (por ejemplo, el motivo de una suspensión): va al log (D-24).
      if (event.detail) {
        deps.logger.info({
          tipo: 'auditoria', accion: event.action, entidad: event.entity, idEntidad: event.entityId ?? null,
          actor: { rol: 'administrador', idPerfil: event.actor.profileId }, detalle: event.detail,
        }, 'detalle de auditoría');
      }
      return;
    }
    deps.logger.info({
      tipo: 'auditoria', accion: event.action, entidad: event.entity, idEntidad: event.entityId ?? null,
      actor: { rol: event.actor.role, idPerfil: event.actor.profileId },
      ...(event.detail ? { detalle: event.detail } : {}),
    }, 'evento de auditoría');
  };
}
