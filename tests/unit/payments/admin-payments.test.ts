import { fixedSettings } from '../../support/settings.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent, OutboxEvent } from '../../../src/application/audit/contract.js';
import type { RequeueOutcome } from '../../../src/domain/audit/repositories/outbox.js';
import { createAdminPaymentsService } from '../../../src/application/payments/admin-payments.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { AdminPaymentDetail, PaymentState, ReconciliationRow, SettlementState } from '../../../src/domain/payments/repositories/admin-payments.js';
import { Conflict, ExternalServiceUnavailable } from '../../../src/shared/errors.js';

/** Pagos para la administración (CP6.3) con dobles: pagos en memoria y una pasarela configurable. */
const finance: ActorContext = { authId: 'a-1', role: 'administrador', profileId: 'adm-f', aal: 'aal2', accountStatus: 'active', level: 'finanzas' };

interface MemPayment {
  bookingId: string; state: PaymentState; charged: number; refunded: number; reference: string | null; settlement: SettlementState; bookingState: string;
  rate?: number | null; subtotal?: number; commission?: number; net?: number;
}

let payments: Map<string, MemPayment>;
let gatewayRefunds: { referencia: string; monto: number }[];
let gatewayAnswer: 'aprobado' | 'rechazado' | 'caida';
let remote: Map<string, { resultado: 'aprobado' | 'rechazado' | 'pendiente'; monto: number }>;
let events: OutboxEvent[];
let audits: AuditEvent[];
let commission: Map<string, number | null>;
let requeued: Array<[string, string]>;
let requeueAnswer: RequeueOutcome;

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
      list: async () => ({ items: [], total: 0, summary: { grossCents: 0, commissionCents: 0, netCents: 0, refundedCents: 0, count: 0 } }),
      detail: async (id) => (payments.has(id) ? detail(id) : null),
      pendingRefunds: async () => ({ items: [], total: 0 }),
      forReconciliation: async () => [...payments.entries()].filter(([, p]) => p.state === 'aprobado' || p.state === 'reembolsado')
        .map(([id, p]): ReconciliationRow => ({ paymentId: id, bookingCode: 'PP-X', reference: p.reference, state: p.state, chargedCents: p.charged })),
    },
    changes: {
      lockForRefund: async (id) => {
        const p = payments.get(id);
        return p ? {
          paymentId: id, bookingId: p.bookingId, state: p.state, chargedCents: p.charged, subtotalCents: p.subtotal ?? p.charged, refundedCents: p.refunded, reference: p.reference,
          settlementState: p.settlement, commissionRate: p.rate ?? null,
        } : null;
      },
      recordRefund: async (id, r) => {
        const p = payments.get(id)!;
        p.refunded += r.amountCents;
        p.commission = r.commissionCents;
        p.net = r.netCents;
        if (r.full) p.state = 'reembolsado';
      },
      lockForSettlement: async (ids) => ids.filter((id) => payments.has(id)).map((id) => {
        const p = payments.get(id)!;
        return { paymentId: id, state: p.state, settlementState: p.settlement, bookingState: p.bookingState, companyId: 'e-1', netCents: p.net ?? p.charged };
      }),
      markSettled: async (ids) => { for (const id of ids) payments.get(id)!.settlement = 'liquidada'; },
    },
    gateway: {
      refund: async (d) => {
        if (gatewayAnswer === 'caida') throw new ExternalServiceUnavailable('La pasarela de pago no respondió', 'gateway_unavailable');
        if (gatewayAnswer === 'aprobado') gatewayRefunds.push({ referencia: d.reference, monto: d.amount });
        return { result: gatewayAnswer, refundReference: d.refundReference };
      },
      query: async (ref) => {
        const r = remote.get(ref);
        if (!r) throw new Conflict('La pasarela no conoce esa referencia', 'unknown_reference');
        return { reference: ref, result: r.resultado, amount: r.monto, date: new Date() };
      },
    },
    companyStatus: {
      lock: async (id) => (commission.has(id) ? { state: 'certificada', commissionRate: commission.get(id)! } : null),
      setCommission: async (id, rate) => { commission.set(id, rate); },
    },
    enqueue: async (e) => { events.push(e); },
    requeueEvent: async (id, type) => { requeued.push([id, type]); return requeueAnswer; },
    audit: async (e) => { audits.push(e); },
    unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
    timeZone: 'America/Santo_Domingo',
    settings: fixedSettings(),
  });
}

const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string; httpStatus?: number }) => `${e.httpStatus}:${e.code}`);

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
  requeued = [];
  requeueAnswer = { result: 'requeued', aggregateId: 'r-9' };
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
    expect(await codeOf(service().refund(finance, 'p-1', { amountCents: 100_001, reason: 'Demasiado' }))).toBe('409:refund_exceeds_charge');
    expect(await codeOf(service().refund(finance, 'p-3', { amountCents: 1, reason: 'Pendiente' }))).toBe('409:payment_not_refundable');
    gatewayAnswer = 'rechazado';
    expect(await codeOf(service().refund(finance, 'p-1', { amountCents: 1_000, reason: 'Rechazado' }))).toBe('409:refund_rejected');
    gatewayAnswer = 'caida';
    expect(await codeOf(service().refund(finance, 'p-1', { amountCents: 1_000, reason: 'Caída' }))).toBe('503:gateway_unavailable');
    expect(await codeOf(service().refund(finance, 'p-x', { amountCents: 1_000, reason: 'No existe' }))).toBe('404:payment_not_found');
    expect(payments.get('p-1')!.refunded).toBe(0);
    expect(events).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('PR-63-009 · el reembolso reparte en proporción: comisión y neto sobre lo retenido con la tasa de la empresa (o la general); un pago liquidado → 409 sin tocar la pasarela [§7.4, CP6.3, S14]', async () => {
    // RD$2.000 con la comisión general (15 %): reembolsar RD$500 deja 1.500 retenidos → comisión 225 y neto 1.275.
    payments.set('p-4', { bookingId: 'r-4', state: 'aprobado', charged: 200_000, refunded: 0, reference: 'REF-4', settlement: 'por_liquidar', bookingState: 'completada' });
    await service().refund(finance, 'p-4', { amountCents: 50_000, reason: 'Faltó un cuarto' });
    expect(payments.get('p-4')).toMatchObject({ refunded: 50_000, commission: 22_500, net: 127_500, state: 'aprobado' });
    // Con tasa propia del 10 % y el resto reembolsado: nada retenido → comisión 0 y neto 0.
    payments.get('p-4')!.rate = 10;
    await service().refund(finance, 'p-4', { amountCents: 150_000, reason: 'Resto' });
    expect(payments.get('p-4')).toMatchObject({ refunded: 200_000, commission: 0, net: 0, state: 'reembolsado' });
    payments.set('p-5', { bookingId: 'r-5', state: 'aprobado', charged: 100_000, refunded: 0, reference: 'REF-1', settlement: 'liquidada', bookingState: 'completada', rate: 10 });
    // p-1 no tiene tasa propia: 15 % de los 90.000 retenidos = 13.500 de comisión y 76.500 de neto.
    await service().refund(finance, 'p-1', { amountCents: 10_000, reason: 'Comisión general' });
    expect(payments.get('p-1')).toMatchObject({ refunded: 10_000, commission: 13_500, net: 76_500 });
    expect(await codeOf(service().refund(finance, 'p-5', { amountCents: 1_000, reason: 'Ya liquidado' }))).toBe('409:payment_settled');
    expect(gatewayRefunds.map((g) => g.referencia)).not.toContain('REF-5');
  });

  it('PR-101-006 · el reembolso parcial de un cobro con ITBIS calcula la comisión sobre el subtotal contenido en lo retenido [DC-2, OC-1 CO-1]', async () => {
    // Cobro de 247.800 con subtotal 210.000: se reembolsan 100.000 y quedan 147.800 retenidos, que contienen 125.254 de subtotal.
    payments.set('p-6', { bookingId: 'r-6', state: 'aprobado', charged: 247_800, subtotal: 210_000, refunded: 0, reference: 'REF-6', settlement: 'por_liquidar', bookingState: 'completada' });
    await service().refund(finance, 'p-6', { amountCents: 100_000, reason: 'Parcial con ITBIS' });
    expect(payments.get('p-6')).toMatchObject({ refunded: 100_000, commission: 18_788, net: 129_012 });
  });

  it('PR-63-003 · liquidar: solo aprobados de reservas completadas y por liquidar; si uno no lo es, 409 con su id y no se liquida ninguno [CP6.3, S9, S15]', async () => {
    const mixed = await service().settle(finance, ['p-1', 'p-2', 'p-x']).catch((e: { code: string; detalles: unknown }) => e);
    expect(mixed).toMatchObject({ code: 'payments_not_settleable', details: { idsPago: ['p-2', 'p-x'] } });
    expect(payments.get('p-1')!.settlement).toBe('por_liquidar');
    expect(await service().settle(finance, ['p-1', 'p-1'])).toEqual({
      settled: 1, adjustments: [],
      companies: [{ companyId: 'e-1', payments: 1, paymentsNetCents: 100_000, chargesCents: 0, creditsCents: 0, totalCents: 100_000 }],
    });
    expect(payments.get('p-1')!.settlement).toBe('liquidada');
    expect(audits.map((a) => [a.action, a.entityId])).toEqual([['liquidar_pago', 'p-1']]);
    expect(await codeOf(service().settle(finance, ['p-1']))).toBe('409:payments_not_settleable');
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
    expect(await codeOf(service().setCommission(finance, 'e-x', 10))).toBe('404:company_not_found');
  });
});

describe('reintento de reembolsos agotados (BE-017)', () => {
  it('PR-125-011 · reintentar un reembolso agotado lo reencola como reembolso_requerido, devuelve en_cola y deja la bitácora con el motivo y el id del evento sobre la reserva [BE-017]', async () => {
    expect(await service().retryRefund(finance, 'ev-1', 'La pasarela estuvo caída')).toEqual({ state: 'en_cola' });
    expect(requeued).toEqual([['ev-1', 'reembolso_requerido']]);
    expect(audits).toEqual([expect.objectContaining({
      action: 'reintentar_reembolso', entity: 'reserva', entityId: 'r-9', reason: 'La pasarela estuvo caída', detail: { idEvento: 'ev-1' },
    })]);
  });

  it('PR-125-012 · un evento inexistente es 404 refund_not_found y uno que no está agotado es 409 refund_not_exhausted, ambos sin bitácora [BE-017]', async () => {
    requeueAnswer = { result: 'not_found' };
    expect(await codeOf(service().retryRefund(finance, 'ev-x', 'Motivo válido'))).toBe('404:refund_not_found');
    requeueAnswer = { result: 'not_exhausted' };
    expect(await codeOf(service().retryRefund(finance, 'ev-2', 'Motivo válido'))).toBe('409:refund_not_exhausted');
    expect(audits).toEqual([]);
  });
});
