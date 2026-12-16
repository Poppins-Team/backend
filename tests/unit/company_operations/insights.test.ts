import { fixedSettings } from '../../support/settings.js';
import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../../src/application/audit/contract.js';
import { createCompanyInsightsService } from '../../../src/application/company_operations/insights.js';
import { createCompanyTicketService } from '../../../src/application/support/company-tickets.js';
import type { CompanyMetrics } from '../../../src/domain/company_operations/repositories/company-insights.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { TicketDetail, Tickets } from '../../../src/domain/support/repositories/tickets.js';

/** Métricas, reseñas y tickets de la empresa (CP4.5) con dobles. */
const NOW = new Date('2030-03-01T12:00:00Z');
const DAY = 86_400_000;
const actor: ActorContext = { authId: 'a-1', role: 'responsable', profileId: 'resp-1', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified' };

const metrics: CompanyMetrics = {
  servicesByCategory: [{ categoryId: 'c-1', categoryName: '=HYPERLINK("http://x")', completed: 3 }],
  grossCents: 300_000, netCents: 255_000, commissionCents: 45_000, refundedCents: 0, paidBookings: 3, averageTicketCents: 100_000,
  ratingTrend: [{ weekStart: '2030-02-25', average: 4.5, reviews: 2 }],
  punctuality: { measured: 2, onTime: 1, rate: 0.5 }, repurchase: { households: 2, repeatHouseholds: 1, rate: 0.5 },
};

function insights(reportResult: 'reported' | 'not_found' | 'not_visible' = 'reported') {
  const calls: { from: Date; to: Date; tolerance: number }[] = [];
  const audits: AuditEvent[] = [];
  const svc = createCompanyInsightsService({
    queries: {
      metrics: async (_c, r, tolerance) => { calls.push({ ...r, tolerance }); return metrics; },
      payments: async () => ({ items: [], summary: { pendingNetCents: 0 }, total: 0, page: 1, limit: 20 }),
      pendingSettlement: async () => ({ paymentsNetCents: 0, chargesCents: 0, creditsCents: 0 }),
      reviews: async () => ({ items: [], total: 0, page: 1, limit: 20, summary: { average: 0, total: 0, byStars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } }),
    },
    reportReview: async () => reportResult,
    audit: async (e) => { audits.push(e); },
    unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
    clock: { now: () => NOW },
    settings: fixedSettings(),
  });
  return { svc, calls, audits };
}

describe('métricas y reseñas de la empresa', () => {
  it('PR-45-003 · las métricas usan por defecto los últimos 30 días y la tolerancia configurada; más de 366 días o un rango invertido es 400 [CP4.5]', async () => {
    const { svc, calls } = insights();
    const r = await svc.metrics(actor, {});
    expect(calls[0]).toEqual({ from: new Date(NOW.getTime() - 30 * DAY), to: NOW, tolerance: 15 });
    expect(r).toMatchObject({ toleranceMinutes: 15, metrics });
    await expect(svc.metrics(actor, { from: new Date(NOW.getTime() - 400 * DAY), to: NOW })).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_range' });
    await expect(svc.metrics(actor, { from: NOW, to: new Date(NOW.getTime() - DAY) })).rejects.toMatchObject({ httpStatus: 400 });
  });

  it('PR-45-004 · el CSV trae todas las métricas, con los textos entre comillas y sin fórmulas (un nombre que empieza con = se neutraliza) [CP4.5, RS-11]', async () => {
    const csv = await insights().svc.metricsCsv(actor, {});
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('"metrica","detalle","valor"');
    expect(lines).toContain('"ingresos_brutos_centavos","",300000');
    expect(lines).toContain('"ticket_promedio_centavos","",100000');
    expect(lines).toContain('"puntualidad_tasa","",0.5');
    expect(lines).toContain('"servicios_completados","\'=HYPERLINK(""http://x"")",3');
    expect(csv).not.toMatch(/(^|,)"?=/m);
  });

  it('PR-45-005 · reportar: reportada deja registro de auditoría; ajena → 404; ya reportada u oculta → 409 [CP4.5, RS-07]', async () => {
    const ok = insights('reported');
    await ok.svc.reportReview(actor, 'res-1');
    expect(ok.audits).toEqual([expect.objectContaining({ action: 'reportar_resena', entityId: 'res-1' })]);
    await expect(insights('not_found').svc.reportReview(actor, 'res-9')).rejects.toMatchObject({ httpStatus: 404, code: 'review_not_found' });
    await expect(insights('not_visible').svc.reportReview(actor, 'res-1')).rejects.toMatchObject({ httpStatus: 409, code: 'review_not_reportable' });
  });
});

describe('tickets de la empresa', () => {
  function tickets(state: TicketDetail['state'] = 'abierto') {
    const opened: unknown[] = [];
    const messages: string[] = [];
    const detail = (id: string): TicketDetail => ({
      ticketId: id, code: 'TK-AAAAAA', type: 'otro', priority: 'baja', state, bookingId: null, slaDue: null, createdAt: NOW, updatedAt: NOW,
      resolution: null, resolvedAt: null, messages: [],
    });
    const repo: Tickets = {
      open: async () => ({ ticketId: 't-1', code: 'TK-AAAAAA' }),
      listForHousehold: async () => ({ items: [], total: 0 }),
      getForHousehold: async () => null,
      addHouseholdMessage: async () => { throw new Error('unused'); },
      listForCompany: async () => ({ items: [], total: 0 }),
      getForCompany: async (c, id) => (c === 'e-1' && id.startsWith('t-') ? detail(id) : null),
      addManagerMessage: async (_t, managerId, content) => { messages.push(`${managerId}:${content}`); return { messageId: 'm-1', author: 'empresa', content, createdAt: NOW }; },
    };
    const svc = createCompanyTicketService({
      tickets: repo,
      openTicket: async (input) => { opened.push(input); return { ticketId: 't-1', code: 'TK-AAAAAA' }; },
      companyOwnsBooking: async (c, b) => c === 'e-1' && b === 'r-propia',
      enqueue: async () => undefined,
      unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
    });
    return { svc, opened, messages };
  }

  it('PR-45-006 · abrir un ticket a nombre del responsable; con una reserva de otra empresa → 404 sin abrir nada [CP4.5, RS-07]', async () => {
    const { svc, opened } = tickets();
    await expect(svc.open(actor, { type: 'otro', bookingId: 'r-ajena', description: 'x' })).rejects.toMatchObject({ httpStatus: 404, code: 'booking_not_found' });
    expect(opened).toEqual([]);
    await svc.open(actor, { type: 'cobro_incorrecto', bookingId: 'r-propia', description: 'No cuadra' });
    expect(opened).toEqual([{ managerId: 'resp-1', type: 'cobro_incorrecto', firstMessage: 'No cuadra', bookingId: 'r-propia' }]);
  });

  it('PR-45-007 · responder: un ticket ajeno es 404, uno resuelto es 409; uno abierto recibe el mensaje del responsable [RF-13, RS-07]', async () => {
    await expect(tickets().svc.addMessage(actor, 'x-9', 'hola')).rejects.toMatchObject({ httpStatus: 404 });
    await expect(tickets('resuelto').svc.addMessage(actor, 't-1', 'hola')).rejects.toMatchObject({ httpStatus: 409, code: 'ticket_resolved' });
    const open = tickets();
    expect((await open.svc.addMessage(actor, 't-1', 'hola')).author).toBe('empresa');
    expect(open.messages).toEqual(['resp-1:hola']);
  });
});
