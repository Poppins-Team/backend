import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent, OutboxEvent } from '../../../src/application/audit/contract.js';
import { createAdminBookingService } from '../../../src/application/bookings/admin-cancellation.js';
import { createReviewModerationService } from '../../../src/application/reviews/moderation.js';
import { createAdminSupportService } from '../../../src/application/support/admin-support.js';
import type { BookingState } from '../../../src/domain/bookings/repositories/bookings.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { ReviewView } from '../../../src/domain/reviews/repositories/reviews.js';
import type { AdminIncident, IncidentState } from '../../../src/domain/support/repositories/incidents.js';
import type { AdminTicketDetail, TicketState } from '../../../src/domain/support/repositories/tickets.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';

/** Soporte, moderación y cancelación por intervención (CP6.4) con dobles en memoria. */
const support: ActorContext = { authId: 'a-1', role: 'administrador', profileId: 'adm-s', aal: 'aal2', accountStatus: 'active', level: 'soporte' };

let ticket: { state: TicketState; assigned: string | null; messages: string[]; resolution: string | null };
let incident: { state: IncidentState } | null;
let review: { moderation: ReviewView['moderation'] } | null;
let booking: { state: BookingState; released: boolean };
let settled: number[];
let events: OutboxEvent[];
let audits: AuditEvent[];
let listArgs: unknown[];
const clock = new FakeClock(new Date('2026-11-23T12:00:00Z'));
const uow = { run: <T>(work: (tx: never) => Promise<T>) => work({ type: 'transaction' } as never) };

const ticketDetail = (): AdminTicketDetail => ({
  ticketId: 't-1', code: 'TK-AAAAAA', type: 'cobro_incorrecto', priority: 'alta', state: ticket.state, bookingId: null, slaDue: null,
  createdAt: new Date(), updatedAt: new Date(), resolution: ticket.resolution, resolvedAt: null, messages: [], openedBy: 'hogar',
  householdId: 'h-1', managerId: null, assignedAdminId: ticket.assigned, company: null,
});
const incidentView = (): AdminIncident => ({
  incidentId: 'i-1', bookingId: 'r-1', bookingCode: 'PP-X', type: 'otro', description: '<b>texto</b>', state: incident!.state, createdAt: new Date(),
  resolvedAt: null, staffId: 's-1', staffName: 'S', companyId: 'e-1', companyName: 'E',
});

function supportService() {
  return createAdminSupportService({
    tickets: {
      listForAdmin: async (filter, now, warnUntil) => { listArgs = [filter, now, warnUntil]; return { items: [], total: 0 }; },
      getForAdmin: async (id) => (id === 't-1' ? ticketDetail() : null),
      lockForAdmin: async (id) => (id === 't-1' ? { state: ticket.state, householdId: 'h-1', managerId: null } : null),
      assign: async (_id, adminId) => { ticket.assigned = adminId; if (ticket.state === 'abierto') ticket.state = 'en_proceso'; },
      addAdminMessage: async (_id, _a, content) => {
        ticket.messages.push(content);
        ticket.state = 'respondido';
        return { messageId: 'm-1', author: 'soporte', content, createdAt: new Date() };
      },
      resolve: async (_id, resolution) => { ticket.state = 'resuelto'; ticket.resolution = resolution; },
    },
    incidents: {
      listForAdmin: async () => ({ items: [], total: 0 }),
      getForAdmin: async (id) => (id === 'i-1' && incident ? incidentView() : null),
      setState: async (id, state) => { if (id !== 'i-1' || !incident) return false; incident.state = state; return true; },
    },
    enqueue: async (e) => { events.push(e); },
    audit: async (e) => { audits.push(e); },
    unitOfWork: uow,
    clock,
  });
}

const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string; httpStatus?: number }) => `${e.httpStatus}:${e.code}`);

beforeEach(() => {
  ticket = { state: 'abierto', assigned: null, messages: [], resolution: null };
  incident = { state: 'abierta' };
  review = { moderation: 'reportada' };
  booking = { state: 'en_camino', released: false };
  settled = [];
  events = [];
  audits = [];
  listArgs = [];
});

describe('soporte para la administración', () => {
  it('PR-64-001 · asignar (a sí mismo por defecto) pasa a en_proceso; responder pasa a respondido y encola ticket_respondido para quien lo abrió; resolver lo cierra; todo con bitácora [RF-13, §7.3, S15]', async () => {
    expect((await supportService().assignTicket(support, 't-1')).assignedAdminId).toBe('adm-s');
    expect(ticket.state).toBe('en_proceso');
    await supportService().replyTicket(support, 't-1', 'Revisamos el cobro');
    expect(ticket.state).toBe('respondido');
    expect(events).toEqual([{ eventType: 'ticket_respondido', aggregate: 'ticket', aggregateId: 't-1', payload: { idUsuario: 'h-1', idResponsable: null } }]);
    const resolved = await supportService().resolveTicket(support, 't-1', 'Se ajustó el cobro');
    expect(resolved).toMatchObject({ state: 'resuelto', resolution: 'Se ajustó el cobro' });
    expect(audits.map((a) => a.action)).toEqual(['asignar_ticket', 'responder_ticket', 'resolver_ticket']);
  });

  it('PR-64-002 · un ticket resuelto no se asigna, no se responde ni se vuelve a resolver (409); uno inexistente es 404 [S9, RS-07]', async () => {
    ticket.state = 'resuelto';
    expect(await codeOf(supportService().assignTicket(support, 't-1'))).toBe('409:ticket_resolved');
    expect(await codeOf(supportService().replyTicket(support, 't-1', 'hola'))).toBe('409:ticket_resolved');
    expect(await codeOf(supportService().resolveTicket(support, 't-1', 'otra vez'))).toBe('409:ticket_resolved');
    expect(await codeOf(supportService().getTicket(support, 't-x'))).toBe('404:ticket_not_found');
    expect(events).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('PR-64-003 · el filtro por SLA usa el reloj: por vencer = en las próximas 4 horas [CP6.4]', async () => {
    await supportService().listTickets(support, { sla: 'por_vencer' });
    expect(listArgs).toEqual([{ sla: 'por_vencer' }, new Date('2026-11-23T12:00:00Z'), new Date('2026-11-23T16:00:00Z')]);
  });

  it('PR-64-004 · incidencias: cambiar el estado deja la bitácora con el estado nuevo; una inexistente es 404 sin bitácora [CP6.4, S15]', async () => {
    expect((await supportService().setIncidentState(support, 'i-1', 'resuelta')).state).toBe('resuelta');
    expect(audits).toEqual([expect.objectContaining({ action: 'cambiar_estado_incidencia', entityId: 'i-1', detail: { estado: 'resuelta' } })]);
    expect(await codeOf(supportService().setIncidentState(support, 'i-x', 'resuelta'))).toBe('404:incident_not_found');
    expect(audits).toHaveLength(1);
  });

  it('PR-64-005 · moderar una reseña la oculta o la vuelve visible con bitácora; el comentario vuelve tal cual [M-004, RS-10, S15]', async () => {
    const comment = '<script>alert("x")</script> & "comillas"';
    const svc = createReviewModerationService({
      reviews: {
        listForAdmin: async () => ({ items: [], total: 0, summary: { average: null } }),
        getForAdmin: async (id) => (id === 'rs-1' && review ? {
          reviewId: 'rs-1', bookingId: 'r-1', companyId: 'e-1', companyName: 'E', rating: 1, comment, tags: [], moderation: review.moderation, createdAt: new Date(),
        } : null),
        moderate: async (id, state) => { if (id !== 'rs-1' || !review) return false; review.moderation = state; return true; },
      },
      audit: async (e) => { audits.push(e); },
      unitOfWork: uow,
    });
    const hidden = await svc.moderate(support, 'rs-1', 'oculta', 'Lenguaje ofensivo');
    expect(hidden).toMatchObject({ moderation: 'oculta', comment });
    expect((await svc.moderate(support, 'rs-1', 'visible', 'Revisada otra vez')).moderation).toBe('visible');
    expect(audits.map((a) => a.detail)).toEqual([{ estado: 'oculta' }, { estado: 'visible' }]);
    // BACKEND-3 G7: el motivo va a la bitácora.
    expect(audits.map((a) => a.reason)).toEqual(['Lenguaje ofensivo', 'Revisada otra vez']);
    expect(await codeOf(svc.moderate(support, 'rs-x', 'oculta', 'Lenguaje ofensivo'))).toBe('404:review_not_found');
  });

  it('PR-64-006 · cancelar por intervención: desde en_camino libera el cupo, reembolsa el 100 % (nada retenido) y deja la bitácora con el motivo; en ejecución → 409 [§7.1, §7.4, S9, S15]', async () => {
    const svc = createAdminBookingService({
      bookings: {
        payable: async (id) => (id === 'r-1' ? { bookingId: 'r-1', householdId: 'h-1', code: 'PP-X', state: booking.state, subtotalCents: 100_000, totalCents: 100_000, createdAt: new Date(), slotId: 'c-1' } : null),
        cancelFrom: async (_id, from) => {
          if (!(from as readonly string[]).includes(booking.state)) return null;
          booking.state = 'cancelada';
          return { slotId: 'c-1' };
        },
      },
      supply: { releaseSlot: async () => { booking.released = true; } },
      settlement: { approvedCharge: async () => ({ chargedCents: 100_000 }), settle: async (_id, retained) => { settled.push(retained); return { refundCents: 100_000 - retained }; } },
      enqueue: async (e) => { events.push(e); },
      audit: async (e) => { audits.push(e); },
      unitOfWork: uow,
    });
    expect(await svc.cancel(support, 'r-1', 'La empresa no llegó')).toEqual({ bookingId: 'r-1', state: 'cancelada', refundCents: 100_000 });
    expect(booking.released).toBe(true);
    expect(settled).toEqual([0]);
    expect(events.map((e) => e.eventType)).toEqual(['reserva_cancelada']);
    expect(audits).toEqual([expect.objectContaining({ action: 'cancelar_reserva', entityId: 'r-1', detail: { motivo: 'La empresa no llegó' } })]);

    booking.state = 'en_ejecucion';
    expect(await codeOf(svc.cancel(support, 'r-1', 'Tarde'))).toBe('409:cancellation_not_allowed');
    expect(await codeOf(svc.cancel(support, 'r-x', 'No existe'))).toBe('404:booking_not_found');
  });
});
