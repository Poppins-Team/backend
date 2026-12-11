import { randomUUID } from 'node:crypto';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { NoticeRecipients, NoticeTarget } from '../../domain/notifications/repositories/notifications.js';
import { NotFound } from '../../shared/errors.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { AdminNoticeService } from './contract.js';

export interface AdminNoticeDeps {
  recipients: Pick<NoticeRecipients, 'noticeTargetExists'>;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  newId?: () => string;
}

const NOT_FOUND: Readonly<Record<Exclude<NoticeTarget['type'], 'rol'>, [string, string]>> = {
  usuario: ['Hogar no encontrado', 'household_not_found'],
  responsable: ['Responsable no encontrado', 'manager_not_found'],
  personal: ['Personal no encontrado', 'staff_not_found'],
  empresa: ['Empresa no encontrada', 'company_not_found'],
};

/**
 * BACKEND-3 G7: aviso manual del administrador. Se encola un evento `aviso_administrador` (con su bitácora en la misma
 * transacción) y el worker lo entrega a la bandeja de cada destinatario y, si tiene dispositivo, por push.
 */
export function createAdminNoticeService(deps: AdminNoticeDeps): AdminNoticeService {
  const newId = deps.newId ?? randomUUID;
  return {
    async send(actor, input, reason) {
      const { target } = input;
      if (target.type !== 'rol' && !(await deps.recipients.noticeTargetExists(target))) {
        const [message, code] = NOT_FOUND[target.type];
        throw new NotFound(message, code);
      }
      const noticeId = newId();
      const where: Record<string, string> = target.type === 'rol' ? { destino: 'rol', rol: target.role } : { destino: target.type, idDestino: target.id };
      await deps.unitOfWork.run(async (tx) => {
        await deps.enqueue({
          eventType: 'aviso_administrador', aggregate: 'aviso', aggregateId: noticeId,
          payload: { titulo: input.title, mensaje: input.message, ...where },
        }, tx);
        await deps.audit({
          actor, action: 'enviar_aviso', entity: 'notificacion', entityId: noticeId, reason,
          newValue: JSON.stringify({ titulo: input.title, ...where }),
        }, tx);
      });
      return { noticeId, target };
    },
  };
}
