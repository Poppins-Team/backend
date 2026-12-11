import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { Adjustment, FinancialAdjustments } from '../../domain/payments/repositories/adjustments.js';
import { Conflict, NotFound, ValidationError } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { RecordAudit } from '../audit/contract.js';
import type { CatalogCompanyStatus } from '../catalog/contract.js';
import type { AdminAdjustmentsService } from './contract.js';

export interface AdminAdjustmentsDeps {
  adjustments: Pick<FinancialAdjustments, 'create' | 'get' | 'lock' | 'markVoided' | 'list' | 'bookingCompany'>;
  companyStatus: Pick<CatalogCompanyStatus, 'lock'>;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
}

const snapshot = (a: Adjustment) => JSON.stringify({
  idEmpresa: a.companyId, idReserva: a.bookingId, tipo: a.kind, montoCentavos: a.amountCents, estadoLiquidacion: a.settlementState, anulado: a.voided,
});

/**
 * Ajustes de dinero del administrador (BACKEND-3 G8). Crear y anular dejan la bitácora en la misma transacción, con el
 * motivo; la liquidación los toma en `createAdminPaymentsService.settle`. La empresa se bloquea al crear (como al fijar
 * la comisión) y el ajuste al anular, para no cruzarse con una liquidación en curso.
 */
export function createAdminAdjustmentsService(deps: AdminAdjustmentsDeps): AdminAdjustmentsService {
  const notFound = () => new NotFound('Ajuste no encontrado', 'adjustment_not_found');

  async function load(adjustmentId: string): Promise<Adjustment> {
    const a = await deps.adjustments.get(adjustmentId);
    if (!a) throw notFound();
    return a;
  }

  return {
    async create(actor, input, reason) {
      const id = await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.companyStatus.lock(input.companyId, tx))) throw new NotFound('Empresa no encontrada', 'company_not_found');
        if (input.bookingId !== undefined) {
          const owner = await deps.adjustments.bookingCompany(input.bookingId, tx);
          if (owner === null) throw new NotFound('Reserva no encontrada', 'booking_not_found');
          if (owner !== input.companyId) throw new ValidationError('La reserva es de otra empresa', undefined, 'booking_company_mismatch');
        }
        const adjustmentId = await deps.adjustments.create({
          companyId: input.companyId, bookingId: input.bookingId ?? null, kind: input.kind, amountCents: input.amountCents, reason, adminId: actor.profileId,
        }, tx);
        const created = await deps.adjustments.get(adjustmentId, tx);
        await deps.audit({
          actor, action: 'crear_ajuste', entity: 'ajuste_financiero', entityId: adjustmentId, reason, previousValue: null, newValue: created ? snapshot(created) : null,
        }, tx);
        return adjustmentId;
      });
      return load(id);
    },

    async list(_actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.adjustments.list(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    async void(actor, adjustmentId, reason) {
      await deps.unitOfWork.run(async (tx) => {
        const a = await deps.adjustments.lock(adjustmentId, tx);
        if (!a) throw notFound();
        if (a.voided) throw new Conflict('El ajuste ya está anulado', 'adjustment_voided');
        // Liquidado: ya se le pagó (o descontó) a la empresa; se corrige con otro ajuste (§8: no se revierte una liquidación).
        if (a.settlementState === 'liquidada') throw new Conflict('El ajuste ya se liquidó: créese otro ajuste para corregirlo', 'adjustment_settled');
        if (!(await deps.adjustments.markVoided(adjustmentId, tx))) throw new Conflict('El ajuste cambió; intente de nuevo', 'adjustment_settled');
        await deps.audit({
          actor, action: 'anular_ajuste', entity: 'ajuste_financiero', entityId: adjustmentId, reason,
          previousValue: snapshot(a), newValue: snapshot({ ...a, voided: true }),
        }, tx);
      });
      return load(adjustmentId);
    },
  };
}
