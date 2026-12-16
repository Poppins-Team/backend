import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../../src/application/audit/contract.js';
import { createAdminAdjustmentsService } from '../../../src/application/payments/admin-adjustments.js';
import { createAdminPaymentsService } from '../../../src/application/payments/admin-payments.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { Adjustment, FinancialAdjustments } from '../../../src/domain/payments/repositories/adjustments.js';
import { fixedSettings } from '../../support/settings.js';

/** BACKEND-3 G8: ajustes de dinero y su paso por la liquidación, con dobles en memoria. */
const finance: ActorContext = { authId: 'a-1', role: 'administrador', profileId: 'adm-f', aal: 'aal2', accountStatus: 'active', level: 'finanzas' };
const tx = { run: <T>(work: (t: never) => Promise<T>) => work({ type: 'transaction' } as never) };
const SETTLED_AT = new Date('2026-12-11T15:00:00Z');

let adjustments: Map<string, Adjustment>;
let audits: AuditEvent[];
let seq: number;

function repo(): FinancialAdjustments {
  const pending = (companies: readonly string[]) =>
    [...adjustments.values()].filter((a) => companies.includes(a.companyId) && a.settlementState === 'por_liquidar' && !a.voided);
  return {
    create: async (a) => {
      const id = `aj-${++seq}`;
      adjustments.set(id, {
        adjustmentId: id, companyId: a.companyId, companyName: 'E', bookingId: a.bookingId, bookingCode: a.bookingId ? 'PP-1' : null, kind: a.kind,
        amountCents: a.amountCents, reason: a.reason, adminId: a.adminId, settlementState: 'por_liquidar', settledAt: null, voided: false, createdAt: new Date(),
      });
      return id;
    },
    get: async (id) => (adjustments.has(id) ? { ...adjustments.get(id)! } : null),
    lock: async (id) => (adjustments.has(id) ? { ...adjustments.get(id)! } : null),
    markVoided: async (id) => {
      const a = adjustments.get(id);
      if (!a || a.voided || a.settlementState !== 'por_liquidar') return false;
      a.voided = true;
      return true;
    },
    list: async () => ({ items: [...adjustments.values()], total: adjustments.size }),
    bookingCompany: async (id) => ({ 'r-1': 'e-1', 'r-2': 'e-2' } as Record<string, string>)[id] ?? null,
    lockPending: async (companies) => pending(companies),
    markSettled: async (ids) => {
      for (const id of ids) Object.assign(adjustments.get(id)!, { settlementState: 'liquidada', settledAt: SETTLED_AT });
      return SETTLED_AT;
    },
    createdOn: async () => [...adjustments.values()],
  };
}

const companyStatus = { lock: async (id: string) => (id.startsWith('e-') ? { state: 'certificada' as const, commissionRate: null } : null) };
const requeueEvent = async () => ({ result: 'not_found' as const, aggregateId: '' });
const service = () => createAdminAdjustmentsService({ adjustments: repo(), companyStatus, audit: async (e) => { audits.push(e); }, unitOfWork: tx });
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string; httpStatus?: number }) => `${e.httpStatus}:${e.code}`);

beforeEach(() => {
  adjustments = new Map();
  audits = [];
  seq = 0;
});

describe('ajustes de dinero (G8)', () => {
  it('PR-148-004 · G8 · crear un cargo deja el motivo en el ajuste y la bitácora; empresa o reserva inexistentes → 404; reserva de otra empresa → 400 [G8]', async () => {
    const a = await service().create(finance, { companyId: 'e-1', bookingId: 'r-1', kind: 'cargo', amountCents: 5_000 }, 'Daño reportado');
    expect(a).toMatchObject({ companyId: 'e-1', bookingId: 'r-1', kind: 'cargo', amountCents: 5_000, reason: 'Daño reportado', adminId: 'adm-f', settlementState: 'por_liquidar' });
    expect(audits).toEqual([expect.objectContaining({ action: 'crear_ajuste', entity: 'ajuste_financiero', entityId: a.adjustmentId, reason: 'Daño reportado', previousValue: null })]);
    expect(await codeOf(service().create(finance, { companyId: 'x-1', kind: 'abono', amountCents: 1 }, 'Motivo válido'))).toBe('404:company_not_found');
    expect(await codeOf(service().create(finance, { companyId: 'e-1', bookingId: 'r-9', kind: 'abono', amountCents: 1 }, 'Motivo válido'))).toBe('404:booking_not_found');
    expect(await codeOf(service().create(finance, { companyId: 'e-1', bookingId: 'r-2', kind: 'abono', amountCents: 1 }, 'Motivo válido'))).toBe('400:booking_company_mismatch');
    expect(adjustments.size).toBe(1);
  });

  it('PR-148-005 · G8 · anular uno pendiente deja la bitácora con el valor anterior y el nuevo; anulado o liquidado → 409; inexistente → 404 [G8]', async () => {
    const a = await service().create(finance, { companyId: 'e-1', kind: 'abono', amountCents: 1_000 }, 'Bono');
    const voided = await service().void(finance, a.adjustmentId, 'Error de captura');
    expect(voided.voided).toBe(true);
    const audit = audits.find((e) => e.action === 'anular_ajuste')!;
    expect(audit.reason).toBe('Error de captura');
    expect(JSON.parse(audit.previousValue!)).toMatchObject({ anulado: false });
    expect(JSON.parse(audit.newValue!)).toMatchObject({ anulado: true });
    expect(await codeOf(service().void(finance, a.adjustmentId, 'Otra vez'))).toBe('409:adjustment_voided');

    const b = await service().create(finance, { companyId: 'e-1', kind: 'cargo', amountCents: 1_000 }, 'Cargo');
    adjustments.get(b.adjustmentId)!.settlementState = 'liquidada';
    expect(await codeOf(service().void(finance, b.adjustmentId, 'Tarde'))).toBe('409:adjustment_settled');
    expect(await codeOf(service().void(finance, 'aj-x', 'No existe'))).toBe('404:adjustment_not_found');
  });

  it('PR-148-006 · G8 · la liquidación toma los pendientes (sin anular) de las empresas de sus pagos y suma neto − cargos + abonos por empresa [G8]', async () => {
    const adj = service();
    const charge = await adj.create(finance, { companyId: 'e-1', kind: 'cargo', amountCents: 5_000 }, 'Cargo');
    const credit = await adj.create(finance, { companyId: 'e-1', kind: 'abono', amountCents: 2_000 }, 'Abono');
    const voided = await adj.create(finance, { companyId: 'e-1', kind: 'abono', amountCents: 9_000 }, 'Anulado');
    await adj.void(finance, voided.adjustmentId, 'Error de captura');
    const other = await adj.create(finance, { companyId: 'e-2', kind: 'cargo', amountCents: 700 }, 'Otra empresa sin pagos');
    audits = [];

    const payments = createAdminPaymentsService({
      queries: {} as never,
      changes: {
        lockForRefund: async () => null, recordRefund: async () => undefined,
        lockForSettlement: async (ids) => ids.map((id) => ({ paymentId: id, state: 'aprobado', settlementState: 'por_liquidar', bookingState: 'completada', companyId: 'e-1', netCents: 40_000 })),
        markSettled: async () => undefined,
      },
      gateway: {} as never,
      companyStatus: { ...companyStatus, setCommission: async () => undefined },
      enqueue: async () => undefined,
      requeueEvent,
      audit: async (e) => { audits.push(e); },
      unitOfWork: tx,
      timeZone: 'America/Santo_Domingo',
      settings: fixedSettings(),
      adjustments: repo(),
    });
    const r = await payments.settle(finance, ['p-1', 'p-2']);
    expect(r.settled).toBe(2);
    expect(r.adjustments.map((a) => [a.adjustmentId, a.settlementState, a.settledAt])).toEqual([
      [charge.adjustmentId, 'liquidada', SETTLED_AT], [credit.adjustmentId, 'liquidada', SETTLED_AT],
    ]);
    expect(r.companies).toEqual([{ companyId: 'e-1', payments: 2, paymentsNetCents: 80_000, chargesCents: 5_000, creditsCents: 2_000, totalCents: 77_000 }]);
    expect(audits.filter((e) => e.action === 'liquidar_ajuste').map((e) => e.entityId)).toEqual([charge.adjustmentId, credit.adjustmentId]);
    // El anulado y el de una empresa sin pagos en esta liquidación siguen por liquidar.
    expect(adjustments.get(voided.adjustmentId)!.settlementState).toBe('por_liquidar');
    expect(adjustments.get(other.adjustmentId)!.settlementState).toBe('por_liquidar');

    // G9 (consulta 11): con idsEmpresa se liquidan los de una empresa sin pagos; el total negativo se devuelve tal cual.
    const onlyCompany = await payments.settle(finance, [], ['e-2']);
    expect(onlyCompany.settled).toBe(0);
    expect(onlyCompany.adjustments.map((a) => a.adjustmentId)).toEqual([other.adjustmentId]);
    expect(onlyCompany.companies).toEqual([{ companyId: 'e-2', payments: 0, paymentsNetCents: 0, chargesCents: 700, creditsCents: 0, totalCents: -700 }]);
    await expect(payments.settle(finance, [], ['x-9'])).rejects.toMatchObject({ httpStatus: 404, code: 'company_not_found' });
  });
});
