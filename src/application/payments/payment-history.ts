import type { PaymentHistoryQueries } from '../../domain/payments/repositories/payment-history.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { PaymentHistoryService } from './contract.js';

/** Historial de pagos del hogar, paginado (CO-3, P6). Solo ve los de sus propias reservas. */
export function createPaymentHistoryService(deps: { queries: PaymentHistoryQueries }): PaymentHistoryService {
  return {
    async list(actor, q) {
      const { page, limit, offset } = normalizePagination({
        ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}),
      });
      const r = await deps.queries.listForHousehold(actor.profileId, { limit, offset });
      return { items: r.items, page, limit, total: r.total };
    },
  };
}
