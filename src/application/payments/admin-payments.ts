import { randomUUID } from 'node:crypto';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { PasarelaPago } from '../../domain/payments/payment-gateway.js';
import type { AdminPaymentChanges, AdminPaymentDetail, AdminPaymentQueries } from '../../domain/payments/repositories/admin-payments.js';
import { Conflicto, esErrorAplicacion, NoEncontrado } from '../../shared/errors.js';
import { porcentajeDe } from '../../shared/money.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CatalogCompanyStatus } from '../catalog/contract.js';
import { RECONCILIATION_MAX, type AdminPaymentsService, type ReconciliationDifference } from './contract.js';

export interface AdminPaymentsDeps {
  queries: AdminPaymentQueries;
  changes: AdminPaymentChanges;
  gateway: Pick<PasarelaPago, 'consultar' | 'reembolsar'>;
  companyStatus: Pick<CatalogCompanyStatus, 'lock' | 'setCommission'>;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
  /** Zona del negocio: el "día" de la conciliación es el de Santo Domingo (D-17). */
  timeZone: string;
  /** D-26: comisión por defecto (porcentaje) si la empresa no tiene una propia. */
  defaultCommission: number;
  newId?: () => string;
}

const paging = (q: { page?: number; limit?: number }) =>
  normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });

/**
 * Pagos para la administración (CP6.3). El reembolso se pide a la pasarela con la fila del pago bloqueada: si la
 * pasarela lo rechaza o no responde, nada cambia; si lo aprueba, se acumula `monto_reembolsado` y la comisión y el
 * neto se recalculan en proporción sobre lo retenido, en la misma transacción (RN-17: el pago nunca se borra). Un
 * pago ya liquidado no se reembolsa por aquí (409).
 */
export function createAdminPaymentsService(deps: AdminPaymentsDeps): AdminPaymentsService {
  const newId = deps.newId ?? randomUUID;
  const notFound = () => new NoEncontrado('Pago no encontrado', 'pago_no_encontrado');

  async function detail(paymentId: string): Promise<AdminPaymentDetail> {
    const d = await deps.queries.detail(paymentId);
    if (!d) throw notFound();
    return d;
  }

  return {
    async list(_actor, q) {
      const page = paging(q);
      const r = await deps.queries.list(
        { ...(q.state ? { state: q.state } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) },
        { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    get: (_actor, paymentId) => detail(paymentId),

    async refund(actor, paymentId, input) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        const p = await deps.changes.lockForRefund(paymentId, tx);
        if (!p) throw notFound();
        if (p.state !== 'aprobado' || !p.reference) {
          throw new Conflicto('Solo se reembolsa un pago aprobado con saldo por devolver', 'pago_no_reembolsable');
        }
        // Ya liquidado: el neto se le pagó a la empresa y no hay dónde descontarlo (decisión de Randy, 2026-11-23).
        if (p.settlementState === 'liquidada') {
          throw new Conflicto('El pago ya se liquidó a la empresa: el reembolso se gestiona por ticket', 'pago_liquidado');
        }
        const available = p.chargedCents - p.refundedCents;
        if (input.amountCents > available) {
          throw new Conflicto('El reembolso excede lo cobrado', 'reembolso_excede', { disponibleCentavos: available });
        }
        const result = await deps.gateway.reembolsar({ referencia: p.reference, referenciaReembolso: `REM-${newId()}`, monto: input.amountCents });
        if (result.resultado !== 'aprobado') throw new Conflicto('La pasarela rechazó el reembolso', 'reembolso_rechazado');
        // Reparto proporcional (misma regla que §7.4): comisión y neto sobre lo que queda retenido.
        const retainedCents = available - input.amountCents;
        const commissionCents = porcentajeDe(retainedCents, p.commissionRate ?? deps.defaultCommission, 'abajo');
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
      const r = await deps.queries.pendingRefunds({ limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    async settle(actor, paymentIds) {
      const ids = [...new Set(paymentIds)];
      await deps.unitOfWork.ejecutar(async (tx) => {
        const found = await deps.changes.lockForSettlement(ids, tx);
        const eligible = new Set(found
          .filter((p) => p.state === 'aprobado' && p.bookingState === 'completada' && p.settlementState === 'por_liquidar')
          .map((p) => p.paymentId));
        const rejected = ids.filter((id) => !eligible.has(id));
        if (rejected.length > 0) {
          throw new Conflicto('Solo se liquidan pagos aprobados de reservas completadas y por liquidar', 'pagos_no_liquidables', { idsPago: rejected });
        }
        await deps.changes.markSettled(ids, tx);
        for (const id of ids) await deps.audit({ actor, action: 'liquidar_pago', entity: 'pago', entityId: id }, tx);
      });
      return { settled: ids.length };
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
          remote = await deps.gateway.consultar(p.reference);
        } catch (e) {
          // La pasarela no conoce la referencia: diferencia. Si no responde, la conciliación entera falla (503).
          if (esErrorAplicacion(e) && e.codigo === 'referencia_desconocida') {
            differences.push({ ...base, kind: 'desconocido_en_pasarela', gateway: null });
            continue;
          }
          throw e;
        }
        const gateway = { result: remote.resultado, amountCents: remote.monto };
        if (remote.resultado !== 'aprobado') differences.push({ ...base, kind: 'estado_distinto', gateway });
        else if (remote.monto !== p.chargedCents) differences.push({ ...base, kind: 'monto_distinto', gateway });
      }
      await deps.audit({ actor, action: 'conciliar_pagos', entity: 'pago', entityId: null, detail: { dia: day, diferencias: String(differences.length) } });
      return { day, reviewed: reviewed.length, matching: reviewed.length - differences.length, truncated: rows.length > RECONCILIATION_MAX, differences };
    },

    async setCommission(actor, companyId, rate) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (!(await deps.companyStatus.lock(companyId, tx))) throw new NoEncontrado('Empresa no encontrada', 'empresa_no_encontrada');
        await deps.companyStatus.setCommission(companyId, rate, tx);
        await deps.audit({
          actor, action: 'cambiar_comision', entity: 'empresa', entityId: companyId, detail: { tasaComision: rate === null ? 'general' : String(rate) },
        }, tx);
      });
      return { companyId, commissionRate: rate };
    },
  };
}
