import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent, OutboxEvent } from '../../../src/application/audit/contract.js';
import { createCompanyBookingService } from '../../../src/application/company_operations/company-bookings.js';
import type { CompanyBookingLock } from '../../../src/domain/bookings/repositories/company-bookings.js';
import type { BookingState } from '../../../src/domain/bookings/repositories/bookings.js';
import type { BookingPolicy } from '../../../src/domain/catalog/repositories/company-status.js';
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
let suspension: { since: Date; policy: BookingPolicy | null } | null;
let candidateCalls: number;

const candidate = (id: string, over: Partial<StaffCandidate> = {}): StaffCandidate => ({
  staffId: id, firstNames: id, lastNames: 'X', verified: true, active: true, available: true, hasCategory: true, scheduleFits: true, busy: false, ...over,
});

function detail(): CompanyBookingDetail {
  return {
    bookingId: booking.bookingId, code: 'PP-AAAAAA', state: booking.state as CompanyBookingDetail['state'], startsAt: new Date(), categoryName: 'General',
    sector: 'Naco', totalCents: 100_000, staff: booking.staffId ? { staffId: booking.staffId, firstNames: 'A', lastNames: 'B' } : null,
    requiresReview: false, reviewReason: null, categoryId: 'cat-1', slot: { slotId: 'c-1', startsAt: new Date(), endsAt: new Date() },
    address: { alias: 'Casa', street: 'Calle 1', sector: 'Naco', city: 'Santo Domingo', latitude: 18.4861, longitude: -69.9312 }, rooms: null, notes: 'Portón verde, tocar dos veces',
    breakdown: { categoryPriceCents: 100_000, addons: [], subtotalCents: 100_000, itbisCents: 0, totalCents: 100_000 },
    payment: { state: 'pendiente', chargedCents: 100_000, commissionCents: 15_000, netCents: 85_000, refundedCents: 0 },
    assignedAt: null, receptionConfirmedAt: booking.receptionConfirmedAt, arrivedAt: null, startedAt: null,
    createdAt: booking.createdAt, enRouteAt: null, finishedAt: null,
    cancellationReason: booking.reason ?? null,
  };
}

function service() {
  return createCompanyBookingService({
    queries: {
      list: async () => ({ items: [], total: 0 }),
      detail: async (c, id) => (c === booking.companyId && id === booking.bookingId ? detail() : null),
      candidates: async (_c, _b, _tz, staffId) => (candidateCalls++, staffId ? (candidates.has(staffId) ? [candidates.get(staffId)!] : []) : [...candidates.values()]),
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
        if (booking.state !== 'confirmada' || !booking.staffId) return false;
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
    companyStatus: { suspension: async () => suspension },
    settlement: { approvedCharge: async () => ({ chargedCents: 100_000 }), settle: async (_id, retained) => { settled.push(retained); return { refundCents: 100_000 - retained }; } },
    enqueue: async (e) => { events.push(e); },
    audit: async (e) => { audits.push(e); },
    unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
    timeZone: 'America/Santo_Domingo',
  });
}

const withState = (state: BookingState, over: Partial<CompanyBookingLock> = {}) => { Object.assign(booking, { state, ...over }); };

beforeEach(() => {
  booking = { bookingId: 'r-1', companyId: 'e-1', state: 'confirmada', staffId: null, receptionConfirmedAt: null, slotId: 'c-1', createdAt: new Date('2026-12-01T10:00:00Z') };
  suspension = null;
  candidateCalls = 0;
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

  it('PR-44-002 · asignar: ya asignada → reserva_ya_asignada; no confirmada (también agendada, BE-008) → reserva_no_asignable; ajena → 404 [CP4.4, RS-07]', async () => {
    withState('confirmada', { staffId: 's-otro' });
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_already_assigned' });
    withState('en_camino', { staffId: null });
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_assignable' });
    withState('agendada');
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_assignable' });
    await expect(service().assign({ ...actor, companyId: 'e-2' }, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 404 });
    await expect(service().get({ ...actor, companyId: 'e-2' }, 'r-1')).rejects.toMatchObject({ httpStatus: 404 });
    expect(tracking).toEqual([]);
  });

  it('PR-122-042 · el detalle de una agendada responde con solo el sector, sin indicaciones, sin pago y sin personal sugerido (ni consulta candidatos) [BE-008, RS-18]', async () => {
    withState('agendada');
    const view = await service().get(actor, 'r-1');
    expect(view.state).toBe('agendada');
    expect(view.address).toEqual({ alias: null, street: null, sector: 'Naco', city: null, latitude: null, longitude: null });
    expect(view).toMatchObject({ notes: null, payment: null, suggestedStaff: [] });
    expect(candidateCalls).toBe(0);
    // La misma reserva confirmada sí trae todo: el recorte es por estado, no por la reserva.
    withState('confirmada');
    const confirmed = await service().get(actor, 'r-1');
    expect(confirmed.address.street).toBe('Calle 1');
    expect(confirmed.notes).not.toBeNull();
    expect(confirmed.payment).not.toBeNull();
  });

  it('PR-122-043 · asignar, reasignar y cancelar una agendada responden 409 con el código de siempre y no escriben nada [BE-008]', async () => {
    withState('agendada');
    await expect(service().assign(actor, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_assignable' });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'reassignment_not_allowed' });
    await expect(service().cancel(actor, 'r-1', 'Sin personal')).rejects.toMatchObject({ httpStatus: 409, code: 'cancellation_not_allowed' });
    expect(booking).toMatchObject({ state: 'agendada', staffId: null });
    expect([tracking, events, audits, released, settled].map((x) => x.length)).toEqual([0, 0, 0, 0, 0]);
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

  it('PR-44-004 · reasignar (DEC-03): sin personal → 409 booking_not_assigned; desde en_camino → 409; confirmada, haya confirmado la recepción o no, cambia el personal, borra la recepción, avisa al anterior y deja el motivo en el log de auditoría [DEC-03]', async () => {
    withState('confirmada', { staffId: null, receptionConfirmedAt: null });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_assigned' });
    withState('en_camino', { receptionConfirmedAt: new Date() });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'reassignment_not_allowed' });
    withState('confirmada', { staffId: 's-ok', receptionConfirmedAt: new Date() });
    await expect(service().reassign(actor, 'r-1', 's-ok', 'Se enfermó')).rejects.toMatchObject({ httpStatus: 409, code: 'same_staff' });

    candidates.set('s-nuevo', candidate('s-nuevo'));
    // Sin confirmación de recepción (antes se exigía): ahora reasigna igual.
    withState('confirmada', { staffId: 's-viejo', receptionConfirmedAt: null });
    await service().reassign(actor, 'r-1', 's-nuevo', 'Se enfermó');
    expect(booking).toMatchObject({ staffId: 's-nuevo', receptionConfirmedAt: null, managerId: 'resp-1' });
    // Con la recepción confirmada, también; la confirmación anterior se borra.
    withState('confirmada', { staffId: 's-viejo', receptionConfirmedAt: new Date() });
    tracking.length = 0; events.length = 0; audits.length = 0;
    await service().reassign(actor, 'r-1', 's-nuevo', 'Se enfermó');
    expect(booking).toMatchObject({ staffId: 's-nuevo', receptionConfirmedAt: null, managerId: 'resp-1' });
    expect(tracking).toEqual([{ staffId: 's-nuevo', type: 'asignado' }]);
    expect(events).toEqual([expect.objectContaining({ eventType: 'personal_asignado', payload: { idPersonal: 's-nuevo', idPersonalAnterior: 's-viejo', reasignacion: true } })]);
    expect(audits).toEqual([expect.objectContaining({ action: 'reasignar_personal', entityId: 'r-1', detail: { motivo: 'Se enfermó', idPersonalAnterior: 's-viejo', idPersonalNuevo: 's-nuevo' } })]);
  });

  it('PR-134-009 · PB-15 · empresa suspendida: con la política mantener opera solo las reservas creadas antes de la suspensión; con cancelar, sin política o con una reserva posterior → 403 company_suspended [DEC-04]', async () => {
    const suspended: ActorContext = { ...actor, companyStatus: 'suspended' };
    candidates.set('s-nuevo', candidate('s-nuevo'));

    // Sin registro de suspensión o con la política cancelar: nada se opera.
    withState('confirmada', { staffId: null });
    await expect(service().assign(suspended, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 403, code: 'company_suspended' });
    suspension = { since: new Date('2026-12-05T00:00:00Z'), policy: 'cancelar' };
    await expect(service().assign(suspended, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 403, code: 'company_suspended' });

    // mantener: una reserva anterior a la suspensión se asigna, se reasigna y se cancela.
    suspension = { since: new Date('2026-12-05T00:00:00Z'), policy: 'mantener' };
    await service().assign(suspended, 'r-1', 's-ok');
    expect(booking.staffId).toBe('s-ok');
    await service().reassign(suspended, 'r-1', 's-nuevo', 'Se enfermó');
    expect(booking.staffId).toBe('s-nuevo');
    await service().cancel(suspended, 'r-1', 'Sin personal');
    expect(booking.state).toBe('cancelada');

    // mantener, pero la reserva se creó después de suspender la empresa: 403 (no debería existir, pero no se opera).
    withState('confirmada', { staffId: null, createdAt: new Date('2026-12-06T00:00:00Z') });
    await expect(service().assign(suspended, 'r-1', 's-ok')).rejects.toMatchObject({ httpStatus: 403, code: 'company_suspended' });
    expect(booking.staffId).toBeNull();

    // Una empresa certificada no consulta la suspensión.
    suspension = null;
    withState('confirmada', { staffId: null, createdAt: new Date('2026-12-06T00:00:00Z') });
    await service().assign(actor, 'r-1', 's-ok');
    expect(booking.staffId).toBe('s-ok');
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

  it('PR-44-007 · el detalle trae los campos BE-006: fechaCreacion, fechaEnCamino, horaFin [BE-006]', async () => {
    // Por defecto, un detalle confimado tiene fechaCreacion y null para los otros dos
    const view = await service().get(actor, 'r-1');
    expect(view.createdAt).toBeInstanceOf(Date);
    expect(view.enRouteAt).toBeNull();
    expect(view.finishedAt).toBeNull();
  });
});
