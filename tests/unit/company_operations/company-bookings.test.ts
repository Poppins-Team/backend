import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent, OutboxEvent } from '../../../src/application/audit/contract.js';
import { createCompanyBookingService } from '../../../src/application/company_operations/company-bookings.js';
import type { CompanyBookingLock } from '../../../src/domain/bookings/repositories/company-bookings.js';
import type { BookingState } from '../../../src/domain/bookings/repositories/bookings.js';
import type { CompanyBookingDetail, StaffCandidate } from '../../../src/domain/company_operations/repositories/company-booking-queries.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';

/** Reservas de la empresa (CP4.4) con dobles: una reserva en memoria y candidatos configurables. */
const actor: ActorContext = { authId: 'a-1', role: 'responsable', profileId: 'resp-1', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified' };

let booking: CompanyBookingLock & { companyId: string; reason?: string; managerId?: string };
let candidates: Map<string, StaffCandidate>;
let tracking: { staffId: string; type: string }[];
let events: OutboxEvent[];
let audits: AuditEvent[];
let released: string[];
let settled: number[];

const candidate = (id: string, over: Partial<StaffCandidate> = {}): StaffCandidate => ({
  staffId: id, firstNames: id, lastNames: 'X', verified: true, active: true, available: true, hasCategory: true, scheduleFits: true, busy: false, ...over,
});

function detail(): CompanyBookingDetail {
  return {
    bookingId: booking.bookingId, code: 'PP-AAAAAA', state: booking.state as CompanyBookingDetail['state'], startsAt: new Date(), categoryName: 'General',
    sector: 'Naco', totalCents: 100_000, staff: booking.staffId ? { staffId: booking.staffId, firstNames: 'A', lastNames: 'B' } : null,
    categoryId: 'cat-1', slot: { slotId: 'c-1', startsAt: new Date(), endsAt: new Date() },
    address: { alias: 'Casa', street: 'Calle 1', sector: 'Naco', city: 'Santo Domingo', latitude: 18.4861, longitude: -69.9312 }, rooms: null, notes: null,
    breakdown: { categoryPriceCents: 100_000, addons: [], subtotalCents: 100_000, itbisCents: 0, totalCents: 100_000 },
    payment: null, assignedAt: null, receptionConfirmedAt: booking.receptionConfirmedAt, arrivedAt: null, startedAt: null, cancellationReason: booking.reason ?? null,
  };
}

function service() {
  return createCompanyBookingService({
    queries: {
      list: async () => ({ items: [], total: 0 }),
      detail: async (c, id) => (c === booking.companyId && id === booking.bookingId && booking.state !== 'agendada' ? detail() : null),
      candidates: async (_c, _b, _tz, staffId) => (staffId ? (candidates.has(staffId) ? [candidates.get(staffId)!] : []) : [...candidates.values()]),
      lockStaff: async () => undefined,
      belongs: async () => true,
    },
    transitions: {
      lockForCompany: async (c, id) => (c === booking.companyId && id === booking.bookingId ? { ...booking } : null),
      assignStaff: async (_id, staffId, managerId) => {
        if (booking.state !== 'confirmada' || booking.staffId) return false;
        Object.assign(booking, { staffId, managerId });
        return true;
      },
      reassignStaff: async (_id, staffId, managerId) => {
        if (booking.state !== 'confirmada' || !booking.receptionConfirmedAt) return false;
        Object.assign(booking, { staffId, managerId, receptionConfirmedAt: null });
        return true;
      },
      cancelByCompany: async (_id, managerId, reason) => {
        if (booking.state !== 'confirmada') return null;
        Object.assign(booking, { state: 'cancelada' as BookingState, managerId, reason });
        return { slotId: booking.slotId };
      },
    },
    tracking: { record: async (e) => { tracking.push({ staffId: e.staffId, type: e.type }); } },
    supply: { releaseSlot: async (id) => { released.push(id); } },
    settlement: { approvedCharge: async () => ({ chargedCents: 100_000 }), settle: async (_id, retained) => { settled.push(retained); return { refundCents: 100_000 - retained }; } },
    enqueue: async (e) => { events.push(e); },
    audit: async (e) => { audits.push(e); },
    unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
    timeZone: 'America/Santo_Domingo',
  });
}

const withState = (state: BookingState, over: Partial<CompanyBookingLock> = {}) => { Object.assign(booking, { state, ...over }); };

beforeEach(() => {
  booking = { bookingId: 'r-1', companyId: 'e-1', state: 'confirmada', staffId: null, receptionConfirmedAt: null, slotId: 'c-1' };
  candidates = new Map([['s-ok', candidate('s-ok')]]);
  tracking = [];
  events = [];
  audits = [];
  released = [];
  settled = [];
});

describe('reservas de la empresa', () => {
  it('PR-44-001 · asignar una confirmada sin personal: guarda el responsable, registra el hito asignado y encola personal_asignado [RF-08, §7.1]', async () => {
    const view = await service().assign(actor, 'r-1', 's-ok');
    expect(booking).toMatchObject({ staffId: 's-ok', managerId: 'resp-1' });
    expect(tracking).toEqual([{ staffId: 's-ok', type: 'asignado' }]);
    expect(events).toEqual([{ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: 'r-1', payload: { idPersonal: 's-ok' } }]);
    expect(view.staff?.staffId).toBe('s-ok');
  });

  it('PR-44-002 · asignar: ya asignada → reserva_ya_asignada; no confirmada → reserva_no_asignable; agendada o ajena → 404 [CP4.4, RS-07]', async () => {
    withState('confirmada', { staffId: 's-otro' });
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_already_assigned' });
    withState('en_camino', { staffId: null });
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_assignable' });
    withState('agendada');
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 404 });
    await expect(service().get(actor, 'r-1')).rejects.toMatchObject({ httpStatus: 404 });
    await expect(service().assign({ ...actor, companyId: 'e-2' }, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 404 });
    expect(tracking).toEqual([]);
  });

  it('PR-44-003 · el personal debe ser asignable: de otra empresa, no verificado, suspendido, no disponible u ocupado → 409 con su motivo [RN-04, CP4.4]', async () => {
    candidates.set('s-pend', candidate('s-pend', { verified: false }));
    candidates.set('s-susp', candidate('s-susp', { active: false }));
    candidates.set('s-vac', candidate('s-vac', { available: false }));
    candidates.set('s-busy', candidate('s-busy', { busy: true }));
    const svc = service();
    for (const [staff, code] of [['s-ajeno', 'staff_of_other_company'], ['s-pend', 'staff_not_verified'], ['s-susp', 'staff_inactive'],
      ['s-vac', 'staff_unavailable'], ['s-busy', 'staff_busy']] as const) {
      await expect(svc.assign(actor, 'r-1', staff)).rejects.toMatchObject({ httpStatus: 409, code: code });
    }
    expect(booking.staffId).toBeNull();
  });

  it('PR-44-004 · reasignar (D-29): antes de la confirmación de recepción o desde en_camino → 409; tras confirmar, cambia el personal, reinicia la recepción, registra el hito y deja el motivo en el log de auditoría [D-29]', async () => {
    withState('confirmada', { staffId: 's-viejo', receptionConfirmedAt: null });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'reassignment_not_allowed' });
    withState('en_camino', { receptionConfirmedAt: new Date() });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'reassignment_not_allowed' });
    withState('confirmada', { staffId: 's-ok', receptionConfirmedAt: new Date() });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'same_staff' });

    candidates.set('s-nuevo', candidate('s-nuevo'));
    withState('confirmada', { staffId: 's-viejo', receptionConfirmedAt: new Date() });
    await service().reassign(actor, 'r-1', 's-nuevo', 'Se enfermó');
    expect(booking).toMatchObject({ staffId: 's-nuevo', receptionConfirmedAt: null, managerId: 'resp-1' });
    expect(tracking).toEqual([{ staffId: 's-nuevo', type: 'asignado' }]);
    expect(events.map((e) => e.eventType)).toEqual(['personal_asignado']);
    expect(audits).toEqual([expect.objectContaining({ action: 'reasignar_personal', entityId: 'r-1', detail: { motivo: 'Se enfermó', idPersonalNuevo: 's-nuevo' } })]);
  });

  it('PR-44-005 · cancelar por falta de personal: solo desde confirmada (en_camino → 409); libera el cupo, reembolsa el 100 % (nada retenido) y encola reserva_cancelada [§7.4, D-28]', async () => {
    withState('en_camino');
    await expect(service().cancel(actor, 'r-1', 'Sin personal')).rejects.toMatchObject({ httpStatus: 409, code: 'cancellation_not_allowed' });
    withState('confirmada');
    const view = await service().cancel(actor, 'r-1', 'Sin personal');
    expect(booking).toMatchObject({ state: 'cancelada', managerId: 'resp-1', reason: 'Sin personal' });
    expect(released).toEqual(['c-1']);
    expect(settled).toEqual([0]);
    expect(events).toEqual([{ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: 'r-1', payload: { porEmpresa: true } }]);
    // RS-18: una cancelada ya no muestra la dirección completa; tampoco hay personal sugerido.
    expect(view.address).toEqual({ alias: null, street: null, sector: 'Naco', city: null, latitude: null, longitude: null });
    expect(view.suggestedStaff).toEqual([]);
  });

  it('PR-44-006 · el detalle de una confirmada trae la dirección completa y solo sugiere personal verificado, activo, disponible, con la categoría, horario compatible y libre [RS-18, CP4.4]', async () => {
    candidates.set('s-sin-cat', candidate('s-sin-cat', { hasCategory: false }));
    candidates.set('s-sin-horario', candidate('s-sin-horario', { scheduleFits: false }));
    candidates.set('s-pend', candidate('s-pend', { verified: false }));
    candidates.set('s-busy', candidate('s-busy', { busy: true }));
    const view = await service().get(actor, 'r-1');
    expect(view.address.street).toBe('Calle 1');
    expect(view.suggestedStaff.map((s) => s.staffId)).toEqual(['s-ok']);
  });
});
