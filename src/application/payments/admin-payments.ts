import type { SettingsProvider } from '../administration/contract.js';
import { randomUUID } from 'node:crypto';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { PaymentGateway } from '../../domain/payments/payment-gateway.js';
import type { AdminPaymentChanges, AdminPaymentDetail, AdminPaymentQueries } from '../../domain/payments/repositories/admin-payments.js';
import type { Adjustment, FinancialAdjustments } from '../../domain/payments/repositories/adjustments.js';
import { Conflict, isAppError, NotFound } from '../../shared/errors.js';
import { commissionOf } from '../../shared/money.js';
import { normalizePagination } from '../../shared/pagination.js';
import { isSettleable, settlementTotalCents } from '../../domain/payments/settlement.js';
import type { EnqueueEvent, RecordAudit, RequeueEvent } from '../audit/contract.js';
import type { CatalogCompanyStatus } from '../catalog/contract.js';
import { RECONCILIATION_MAX, type AdminPaymentsService, type ReconciliationDifference, type SettlementCompany } from './contract.js';

export interface AdminPaymentsDeps {
  queries: AdminPaymentQueries;
  changes: AdminPaymentChanges;
  gateway: Pick<PaymentGateway, 'query' | 'refund'>;
  companyStatus: Pick<CatalogCompanyStatus, 'lock' | 'setCommission'>;
  enqueue: EnqueueEvent;
  requeueEvent: RequeueEvent;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  /** Zona del negocio: el "día" de la conciliación es el de Santo Domingo (D-17). */
  timeZone: string;
  /** D-26: comisión por defecto (porcentaje) si la empresa no tiene una propia. */
  settings: SettingsProvider;
  /**
   * BACKEND-3 G8: ajustes de dinero. La liquidación toma los pendientes de las empresas de sus pagos y la conciliación
   * los muestra aparte. Sin esta dependencia, la liquidación y la conciliación son solo de pagos.
   */
  adjustments?: Pick<FinancialAdjustments, 'lockPending' | 'markSettled' | 'createdOn'>;
  newId?: () => string;
}

const paging = (q: { page?: number; limit?: number }) =>
  normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });

/**
 * Pagos para la administración (CP6.3). El reembolso se pide a la pasarela con la fila del pago bloqueada: si la
 * pasarela lo rechaza o no responde, nada cambia; si lo aprueba, se acumula `monto_reembolsado` y la comisión y el
 * neto se recalculan en proporción sobre lo retenido, en la misma transacción (RN-17: el pago nunca se borra). Un
 * pago ya liquidado no se reembolsa por aquí (409).
 */
export function createAdminPaymentsService(deps: AdminPaymentsDeps): AdminPaymentsService {
  const newId = deps.newId ?? randomUUID;
  const notFound = () => new NotFound('Pago no encontrado', 'payment_not_found');

  async function detail(paymentId: string): Promise<AdminPaymentDetail> {
    const d = await deps.queries.detail(paymentId);
    if (!d) throw notFound();
    return d;
  }

  return {
    async list(_actor, q) {
      const page = paging(q);
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.queries.list(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    get: (_actor, paymentId) => detail(paymentId),

    async refund(actor, paymentId, input) {
      await deps.unitOfWork.run(async (tx) => {
        const p = await deps.changes.lockForRefund(paymentId, tx);
        if (!p) throw notFound();
        if (p.state !== 'aprobado' || !p.reference) {
          throw new Conflict('Solo se reembolsa un pago aprobado con saldo por devolver', 'payment_not_refundable');
        }
        // Ya liquidado: el neto se le pagó a la empresa y no hay dónde descontarlo (decisión de Randy, 2026-11-23).
        if (p.settlementState === 'liquidada') {
          throw new Conflict('El pago ya se liquidó a la empresa: el reembolso se gestiona por ticket', 'payment_settled');
        }
        const available = p.chargedCents - p.refundedCents;
        if (input.amountCents > available) {
          throw new Conflict('El reembolso excede lo cobrado', 'refund_exceeds_charge', { disponibleCentavos: available });
        }
        const result = await deps.gateway.refund({ reference: p.reference, refundReference: `REM-${newId()}`, amount: input.amountCents });
        if (result.result !== 'aprobado') throw new Conflict('La pasarela rechazó el reembolso', 'refund_rejected');
        // Reparto proporcional (misma regla que §7.4): comisión (sobre la parte del subtotal sin ITBIS, DC-2) y neto sobre lo que queda retenido.
        const retainedCents = available - input.amountCents;
        const commissionCents = commissionOf(retainedCents, p.chargedCents, p.subtotalCents, p.commissionRate ?? (await deps.settings.current()).defaultCommission);
        await deps.changes.recordRefund(paymentId, {
          amountCents: input.amountCents, full: retainedCents === 0, commissionCents, netCents: retainedCents - commissionCents,
        }, tx);
        await deps.enqueue({ eventType: 'reembolso_procesado', aggregate: 'reserva', aggregateId: p.bookingId, payload: { montoCentavos: input.amountCents } }, tx);
        await deps.audit({
          actor, action: 'reembolsar_pago', entity: 'pago', entityId: paymentId,
          detail: { montoCentavos: String(input.amountCents), motivo: input.reason },
        }, tx);
      });
      return detail(paymentId);
    },

    async pendingRefunds(_actor, q) {
      const page = paging(q);
      const r = await deps.queries.pendingRefunds({ limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    async settle(actor, paymentIds, companyIds = []) {
      const ids = [...new Set(paymentIds)];
      const onlyAdjustments = [...new Set(companyIds)];
      return deps.unitOfWork.run(async (tx) => {
        const found = await deps.changes.lockForSettlement(ids, tx);
        const eligible = found.filter((p) => isSettleable({ state: p.state, bookingState: p.bookingState, settlementState: p.settlementState }));
        const eligibleIds = new Set(eligible.map((p) => p.paymentId));
        const rejected = ids.filter((id) => !eligibleIds.has(id));
        if (rejected.length > 0) {
          throw new Conflict('Solo se liquidan pagos aprobados de reservas completadas y por liquidar', 'payments_not_settleable', { idsPago: rejected });
        }
        await deps.changes.markSettled(ids, tx);
        for (const id of ids) await deps.audit({ actor, action: 'liquidar_pago', entity: 'pago', entityId: id }, tx);

        // G8: los ajustes pendientes de cada empresa entran en esta liquidación (bloqueados: no se anulan a la vez).
        const byCompany = new Map<string, SettlementCompany>();
        const company = (companyId: string): SettlementCompany => {
          const c = byCompany.get(companyId) ?? { companyId, payments: 0, paymentsNetCents: 0, chargesCents: 0, creditsCents: 0, totalCents: 0 };
          byCompany.set(companyId, c);
          return c;
        };
        for (const p of eligible) {
          const c = company(p.companyId);
          c.payments += 1;
          c.paymentsNetCents += p.netCents;
        }
        // G9 (consulta 11): `idsEmpresa` liquida los ajustes de esas empresas aunque no tengan pagos por liquidar.
        for (const companyId of onlyAdjustments) {
          if (!(await deps.companyStatus.lock(companyId, tx))) throw new NotFound('Empresa no encontrada', 'company_not_found');
          company(companyId);
        }
        const adjustments: Adjustment[] = deps.adjustments ? await deps.adjustments.lockPending([...byCompany.keys()], tx) : [];
        for (const a of adjustments) {
          const c = byCompany.get(a.companyId)!;
          if (a.kind === 'cargo') c.chargesCents += a.amountCents;
          else c.creditsCents += a.amountCents;
        }
        let settledAt: Date | null = null;
        if (deps.adjustments && adjustments.length > 0) {
          settledAt = await deps.adjustments.markSettled(adjustments.map((a) => a.adjustmentId), tx);
          for (const a of adjustments) {
            await deps.audit({ actor, action: 'liquidar_ajuste', entity: 'ajuste_financiero', entityId: a.adjustmentId, detail: { idEmpresa: a.companyId } }, tx);
          }
        }
        const companies = [...byCompany.values()].map((c) => ({ ...c, totalCents: settlementTotalCents(c.paymentsNetCents, c.chargesCents, c.creditsCents) }));
        return {
          settled: ids.length,
          adjustments: adjustments.map((a) => ({ ...a, settlementState: 'liquidada' as const, settledAt })),
          companies,
        };
      });
    },

    async reconcile(actor, day) {
      const rows = await deps.queries.forReconciliation(day, deps.timeZone, RECONCILIATION_MAX + 1);
      const reviewed = rows.slice(0, RECONCILIATION_MAX);
      const differences: ReconciliationDifference[] = [];
      for (const p of reviewed) {
        const local = { state: p.state, chargedCents: p.chargedCents };
        const base = { paymentId: p.paymentId, bookingCode: p.bookingCode, reference: p.reference, local };
        if (!p.reference) {
          differences.push({ ...base, kind: 'desconocido_en_pasarela', gateway: null });
          continue;
        }
        let remote;
        try {
          remote = await deps.gateway.query(p.reference);
        } catch (e) {
          // La pasarela no conoce la referencia: diferencia. Si no responde, la conciliación entera falla (503).
          if (isAppError(e) && e.code === 'unknown_reference') {
            differences.push({ ...base, kind: 'desconocido_en_pasarela', gateway: null });
            continue;
          }
          throw e;
        }
        const gateway = { result: remote.result, amountCents: remote.amount };
        if (remote.result !== 'aprobado') differences.push({ ...base, kind: 'estado_distinto', gateway });
        else if (remote.amount !== p.chargedCents) differences.push({ ...base, kind: 'monto_distinto', gateway });
      }
      await deps.audit({ actor, action: 'conciliar_pagos', entity: 'pago', entityId: null, detail: { dia: day, diferencias: String(differences.length) } });
      // G8: los ajustes no pasan por la pasarela; se muestran aparte, sin contar en los revisados.
      const adjustments = deps.adjustments ? await deps.adjustments.createdOn(day, deps.timeZone) : undefined;
      return {
        day, reviewed: reviewed.length, matching: reviewed.length - differences.length, truncated: rows.length > RECONCILIATION_MAX, differences,
        ...(adjustments ? { adjustments } : {}),
      };
    },

    async setCommission(actor, companyId, rate) {
      await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.companyStatus.lock(companyId, tx))) throw new NotFound('Empresa no encontrada', 'company_not_found');
        await deps.companyStatus.setCommission(companyId, rate, tx);
        await deps.audit({
          actor, action: 'cambiar_comision', entity: 'empresa', entityId: companyId, detail: { tasaComision: rate === null ? 'general' : String(rate) },
        }, tx);
      });
      return { companyId, commissionRate: rate };
    },

    async retryRefund(actor, eventId, reason) {
      return deps.unitOfWork.run(async (tx) => {
        const result = await deps.requeueEvent(eventId, 'reembolso_requerido', tx);
        if (result.result === 'not_found') {
          throw new NotFound('Reembolso pendiente no encontrado', 'refund_not_found');
        }
        if (result.result === 'not_exhausted') {
          throw new Conflict('El reembolso no está agotado: ya está en cola o se procesó', 'refund_not_exhausted');
        }
        // result.result === 'requeued'
        await deps.audit({
          actor, action: 'reintentar_reembolso', entity: 'reserva', entityId: result.aggregateId, reason,
          detail: { idEvento: eventId },
        }, tx);
        return { state: 'en_cola' as const };
      });
    },
  };
}
