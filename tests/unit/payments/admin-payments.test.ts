import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent, OutboxEvent } from '../../../src/application/audit/contract.js';
import { createAdminPaymentsService } from '../../../src/application/payments/admin-payments.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { AdminPaymentDetail, PaymentState, ReconciliationRow, SettlementState } from '../../../src/domain/payments/repositories/admin-payments.js';
import { Conflicto, ServicioExternoNoDisponible } from '../../../src/shared/errors.js';

/** Pagos para la administración (CP6.3) con dobles: pagos en memoria y una pasarela configurable. */
const finance: ActorContext = { authId: 'a-1', role: 'administrador', profileId: 'adm-f', aal: 'aal2', accountStatus: 'active', level: 'finanzas' };

interface MemPayment { bookingId: string; state: PaymentState; charged: number; refunded: number; reference: string | null; settlement: SettlementState; bookingState: string }

let payments: Map<string, MemPayment>;
let gatewayRefunds: { referencia: string; monto: number }[];
let gatewayAnswer: 'aprobado' | 'rechazado' | 'caida';
let remote: Map<string, { resultado: 'aprobado' | 'rechazado' | 'pendiente'; monto: number }>;
let events: OutboxEvent[];
let audits: AuditEvent[];
let commission: Map<string, number | null>;

const detail = (id: string): AdminPaymentDetail => {
  const p = payments.get(id)!;
  return {
    paymentId: id, bookingId: p.bookingId, bookingCode: 'PP-X', companyId: 'e-1', companyName: 'E', state: p.state, settlementState: p.settlement,
    methodType: 'tarjeta_credito', chargedCents: p.charged, commissionCents: 0, netCents: p.charged, refundedCents: p.refunded, transactionDate: null,
    createdAt: new Date(), reference: p.reference, bookingState: p.bookingState, settledAt: null, attempts: [],
  };
};

function service() {
  return createAdminPaymentsService({
    queries: {
      list: async () => ({ items: [], total: 0 }),
      detail: async (id) => (payments.has(id) ? detail(id) : null),
      pendingRefunds: async () => ({ items: [], total: 0 }),
      forReconciliation: async () => [...payments.entries()].filter(([, p]) => p.state === 'aprobado' || p.state === 'reembolsado')
        .map(([id, p]): ReconciliationRow => ({ paymentId: id, bookingCode: 'PP-X', reference: p.reference, state: p.state, chargedCents: p.charged })),
    },
    changes: {
      lockForRefund: async (id) => {
        const p = payments.get(id);
        return p ? { paymentId: id, bookingId: p.bookingId, state: p.state, chargedCents: p.charged, refundedCents: p.refunded, reference: p.reference } : null;
      },
      recordRefund: async (id, amount, full) => {
        const p = payments.get(id)!;
        p.refunded += amount;
        if (full) p.state = 'reembolsado';
      },
      lockForSettlement: async (ids) => ids.filter((id) => payments.has(id)).map((id) => {
        const p = payments.get(id)!;
        return { paymentId: id, state: p.state, settlementState: p.settlement, bookingState: p.bookingState };
      }),
      markSettled: async (ids) => { for (const id of ids) payments.get(id)!.settlement = 'liquidada'; },
    },
    gateway: {
      reembolsar: async (d) => {
        if (gatewayAnswer === 'caida') throw new ServicioExternoNoDisponible('La pasarela de pago no respondió', 'pasarela_no_disponible');
        if (gatewayAnswer === 'aprobado') gatewayRefunds.push({ referencia: d.referencia, monto: d.monto });
        return { resultado: gatewayAnswer, referenciaReembolso: d.referenciaReembolso };
      },
      consultar: async (ref) => {
        const r = remote.get(ref);
        if (!r) throw new Conflicto('La pasarela no conoce esa referencia', 'referencia_desconocida');
        return { referencia: ref, resultado: r.resultado, monto: r.monto, fecha: new Date() };
      },
    },
    companyStatus: {
      lock: async (id) => (commission.has(id) ? { state: 'certificada', commissionRate: commission.get(id)! } : null),
      setCommission: async (id, rate) => { commission.set(id, rate); },
    },
    enqueue: async (e) => { events.push(e); },
    audit: async (e) => { audits.push(e); },
    unitOfWork: { ejecutar: (work) => work({ tipo: 'transaccion' } as never) },
    timeZone: 'America/Santo_Domingo',
  });
}

const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { codigo?: string; estadoHttp?: number }) => `${e.estadoHttp}:${e.codigo}`);

beforeEach(() => {
  payments = new Map([
    ['p-1', { bookingId: 'r-1', state: 'aprobado', charged: 100_000, refunded: 0, reference: 'REF-1', settlement: 'por_liquidar', bookingState: 'completada' }],
    ['p-2', { bookingId: 'r-2', state: 'aprobado', charged: 50_000, refunded: 0, reference: 'REF-2', settlement: 'por_liquidar', bookingState: 'confirmada' }],
    ['p-3', { bookingId: 'r-3', state: 'pendiente', charged: 50_000, refunded: 0, reference: null, settlement: 'por_liquidar', bookingState: 'agendada' }],
  ]);
  gatewayRefunds = [];
  gatewayAnswer = 'aprobado';
  remote = new Map([['REF-1', { resultado: 'aprobado', monto: 100_000 }], ['REF-2', { resultado: 'aprobado', monto: 50_000 }]]);
  events = [];
  audits = [];
  commission = new Map([['e-1', null]]);
});

describe('pagos para la administración', () => {
  it('PR-63-001 · reembolso parcial y luego el resto: se acumula, pasa a reembolsado al completar, encola reembolso_procesado y deja la bitácora con el motivo [RN-17, §7.3, S14, S15]', async () => {
    const partial = await service().refund(finance, 'p-1', { amountCents: 30_000, reason: 'Faltó la cocina' });
    expect(partial).toMatchObject({ state: 'aprobado', refundedCents: 30_000 });
    const rest = await service().refund(finance, 'p-1', { amountCents: 70_000, reason: 'Resto' });
    expect(rest).toMatchObject({ state: 'reembolsado', refundedCents: 100_000 });
    expect(gatewayRefunds).toEqual([{ referencia: 'REF-1', monto: 30_000 }, { referencia: 'REF-1', monto: 70_000 }]);
    expect(events.map((e) => [e.eventType, e.aggregateId, e.payload])).toEqual([
      ['reembolso_procesado', 'r-1', { montoCentavos: 30_000 }], ['reembolso_procesado', 'r-1', { montoCentavos: 70_000 }],
    ]);
    expect(audits[0]).toMatchObject({ action: 'reembolsar_pago', entity: 'pago', entityId: 'p-1', detail: { montoCentavos: '30000', motivo: 'Faltó la cocina' } });
  });

  it('PR-63-002 · un reembolso que excede lo cobrado, sobre un pago no aprobado o rechazado por la pasarela es 409 y nada cambia; si la pasarela no responde, 503 [RN-17, S14, S9]', async () => {
    expect(await codeOf(service().refund(finance, 'p-1', { amountCents: 100_001, reason: 'Demasiado' }))).toBe('409:reembolso_excede');
    expect(await codeOf(service().refund(finance, 'p-3', { amountCents: 1, reason: 'Pendiente' }))).toBe('409:pago_no_reembolsable');
    gatewayAnswer = 'rechazado';
    expect(await codeOf(service().refund(finance, 'p-1', { amountCents: 1_000, reason: 'Rechazado' }))).toBe('409:reembolso_rechazado');
    gatewayAnswer = 'caida';
    expect(await codeOf(service().refund(finance, 'p-1', { amountCents: 1_000, reason: 'Caída' }))).toBe('503:pasarela_no_disponible');
    expect(await codeOf(service().refund(finance, 'p-x', { amountCents: 1_000, reason: 'No existe' }))).toBe('404:pago_no_encontrado');
    expect(payments.get('p-1')!.refunded).toBe(0);
    expect(events).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('PR-63-003 · liquidar: solo aprobados de reservas completadas y por liquidar; si uno no lo es, 409 con su id y no se liquida ninguno [CP6.3, S9, S15]', async () => {
    const mixed = await service().settle(finance, ['p-1', 'p-2', 'p-x']).catch((e: { codigo: string; detalles: unknown }) => e);
    expect(mixed).toMatchObject({ codigo: 'pagos_no_liquidables', detalles: { idsPago: ['p-2', 'p-x'] } });
    expect(payments.get('p-1')!.settlement).toBe('por_liquidar');
    expect(await service().settle(finance, ['p-1', 'p-1'])).toEqual({ settled: 1 });
    expect(payments.get('p-1')!.settlement).toBe('liquidada');
    expect(audits.map((a) => [a.action, a.entityId])).toEqual([['liquidar_pago', 'p-1']]);
    expect(await codeOf(service().settle(finance, ['p-1']))).toBe('409:pagos_no_liquidables');
  });

  it('PR-63-004 · la conciliación detecta un monto distinto, un estado distinto y una referencia que la pasarela no conoce, y queda en la bitácora [CP6.3, S14, S15]', async () => {
    payments.set('p-4', { bookingId: 'r-4', state: 'aprobado', charged: 20_000, refunded: 0, reference: 'REF-4', settlement: 'por_liquidar', bookingState: 'completada' });
    payments.set('p-5', { bookingId: 'r-5', state: 'aprobado', charged: 20_000, refunded: 0, reference: 'REF-5', settlement: 'por_liquidar', bookingState: 'completada' });
    remote.set('REF-2', { resultado: 'aprobado', monto: 49_000 });
    remote.set('REF-5', { resultado: 'rechazado', monto: 20_000 });
    const r = await service().reconcile(finance, '2026-11-23');
    expect(r).toMatchObject({ day: '2026-11-23', reviewed: 4, matching: 1, truncated: false });
    expect(r.differences.map((d) => [d.paymentId, d.kind])).toEqual([['p-2', 'monto_distinto'], ['p-4', 'desconocido_en_pasarela'], ['p-5', 'estado_distinto']]);
    expect(audits).toEqual([expect.objectContaining({ action: 'conciliar_pagos', detail: { dia: '2026-11-23', diferencias: '3' } })]);
  });

  it('PR-63-005 · la comisión de una empresa se fija o vuelve a la general (null), con bitácora; una empresa inexistente es 404 [D-26, S15]', async () => {
    expect(await service().setCommission(finance, 'e-1', 12.5)).toEqual({ companyId: 'e-1', commissionRate: 12.5 });
    expect(commission.get('e-1')).toBe(12.5);
    await service().setCommission(finance, 'e-1', null);
    expect(commission.get('e-1')).toBeNull();
    expect(audits.map((a) => a.detail)).toEqual([{ tasaComision: '12.5' }, { tasaComision: 'general' }]);
    expect(await codeOf(service().setCommission(finance, 'e-x', 10))).toBe('404:empresa_no_encontrada');
  });
});
