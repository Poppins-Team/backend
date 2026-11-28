import type { AuditLogQueries } from '../../domain/audit/repositories/audit-log-queries.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { AuditLogService } from './contract.js';

/** Consulta de la bitácora (CP6.5). Solo lectura: la bitácora es de solo inserción (RS-21). */
export function createAuditLogService(deps: { queries: AuditLogQueries }): AuditLogService {
  return {
    async list(_actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const r = await deps.queries.list({
        ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(q.adminId ? { adminId: q.adminId } : {}), ...(q.action ? { action: q.action } : {}),
      }, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },
  };
}
