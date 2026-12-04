import type { AdminBookingDetail, AdminBookingQueries } from '../../domain/bookings/repositories/admin-booking-queries.js';
import { NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import { levelsFor } from '../identity/contract.js';
import type { RecordAudit } from '../audit/contract.js';
import type { AdminBookingQueryService, AdminBookingView } from './contract.js';

export interface AdminBookingQueryDeps {
  queries: AdminBookingQueries;
  audit: RecordAudit;
}

/**
 * Consulta de reservas del administrador (CO-4, §1.4.5.4). El listado y el detalle son para todos los niveles; la calle
 * y la ciudad solo las ven superadmin, operaciones y soporte (RS-18). Cada detalle consultado queda en la bitácora.
 */
export function createAdminBookingQueryService(deps: AdminBookingQueryDeps): AdminBookingQueryService {
  const fullAddressLevels = levelsFor('support_operations') as readonly string[];

  return {
    async list(_actor, q) {
      const { page, limit, offset } = normalizePagination({
        ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}),
      });
      const r = await deps.queries.list({
        ...(q.state ? { state: q.state } : {}), ...(q.companyId ? { companyId: q.companyId } : {}),
        ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(q.code ? { code: q.code } : {}),
      }, { limit, offset });
      return { items: r.items, page, limit, total: r.total };
    },

    async get(actor, bookingId) {
      const detail = await deps.queries.get(bookingId);
      if (!detail) throw new NotFound('Reserva no encontrada', 'booking_not_found');
      await deps.audit({ actor, action: 'ver_reserva', entity: 'reserva', entityId: bookingId });
      return withAddressFor(detail, actor.level !== undefined && fullAddressLevels.includes(actor.level));
    },
  };
}

function withAddressFor(detail: AdminBookingDetail, full: boolean): AdminBookingView {
  const { address, ...rest } = detail;
  return { ...rest, address: full ? address : { alias: null, street: null, sector: address.sector, city: null, latitude: null, longitude: null } };
}
