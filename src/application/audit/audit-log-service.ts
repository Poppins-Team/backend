import type { AuditLogQueries } from '../../domain/audit/repositories/audit-log-queries.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { AuditLogService } from './contract.js';

/** Consulta de la bitácora (CP6.5). Solo lectura: la bitácora es de solo inserción (RS-21). */
export function createAuditLogService(deps: { queries: AuditLogQueries }): AuditLogService {
  return {
    async list(_actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.queries.list(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },
  };
}
