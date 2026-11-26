import type { AuditLogQueries } from '../../domain/audit/repositories/audit-log-queries.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { AuditLogService } from './contract.js';

/** Consulta de la bitácora (CP6.5). Solo lectura: la bitácora es de solo inserción (RS-21). */
export function createAuditLogService(deps: { queries: AuditLogQueries }): AuditLogService {
  return {
    async list(_actor, q) {
      const page = normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });
      const r = await deps.queries.list({
        ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(q.adminId ? { adminId: q.adminId } : {}), ...(q.action ? { action: q.action } : {}),
      }, { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },
  };
}
