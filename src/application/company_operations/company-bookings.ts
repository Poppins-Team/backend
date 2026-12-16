import type { CompanyBookingDetail, CompanyBookingQueries, StaffCandidate } from '../../domain/company_operations/repositories/company-booking-queries.js';
import { companyOwnerOf, type OnBehalfOfCompany } from '../../domain/administration/on-behalf.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflict, Forbidden, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CompanyBookingTransitions } from '../bookings/contract.js';
import type { CatalogBookingSupply, CatalogCompanyStatus } from '../catalog/contract.js';
import type { CancellationSettlement } from '../payments/contract.js';
import type { RecordTrackingEvents } from '../tracking/contract.js';
import type { CompanyBookingService, CompanyBookingView } from './contract.js';

export interface CompanyBookingDeps {
  queries: CompanyBookingQueries;
  transitions: CompanyBookingTransitions;
  tracking: RecordTrackingEvents;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  /** DEC-04: con la empresa suspendida y la política `mantener`, solo se opera lo creado antes de la suspensión. */
  companyStatus: Pick<CatalogCompanyStatus, 'suspension'>;
  settlement: CancellationSettlement;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  /** Zona de los horarios semanales del personal. */
  timeZone: string;
}

/** Estados en los que la empresa ve la dirección completa (RS-18). */
const FULL_ADDRESS = new Set(['confirmada', 'en_camino', 'en_ejecucion', 'completada']);

const suggested = (c: StaffCandidate) => c.verified && c.active && c.available && c.hasCategory && c.scheduleFits && !c.busy;

/** Reservas de la empresa (CP4.4). Todas las escrituras van con la reserva bloqueada y el personal serializado. */
export function createCompanyBookingService(deps: CompanyBookingDeps): CompanyBookingService {
  const notFound = () => new NotFound('Reserva no encontrada', 'booking_not_found');

  /**
   * La empresa y quién asigna. BACKEND-3 G6: con `onBehalf` actúa un administrador a nombre de la empresa de la reserva;
   * `id_responsable` queda nulo y quién fue queda en la bitácora.
   */
  function ids(actor: ActorContext, onBehalf?: OnBehalfOfCompany): { companyId: string; managerId: string | null } {
    const companyId = companyOwnerOf(actor, onBehalf);
    return { companyId, managerId: onBehalf ? null : actor.profileId };
  }

  /** Bitácora de la asignación hecha por un administrador (§3.4), en la misma transacción. */
  async function auditAdmin(actor: ActorContext, onBehalf: OnBehalfOfCompany | undefined, action: string, bookingId: string,
    previousStaffId: string | null, staffId: string, tx: Transaction): Promise<void> {
    if (!onBehalf) return;
    await deps.audit({
      actor, action, entity: 'reserva', entityId: bookingId, reason: onBehalf.reason,
      previousValue: JSON.stringify({ idPersonal: previousStaffId }), newValue: JSON.stringify({ idPersonal: staffId }),
      detail: { idEmpresa: onBehalf.companyId },
    }, tx);
  }

  async function view(companyId: string, d: CompanyBookingDetail, tx?: Transaction): Promise<CompanyBookingView> {
    const full = FULL_ADDRESS.has(d.state);
    const candidates = d.state === 'confirmada' ? await deps.queries.candidates(companyId, d.bookingId, deps.timeZone, undefined, tx) : [];
    // BE-008: una agendada es solo de consulta; hasta la confirmación no se exponen las indicaciones del hogar ni el pago (RS-18).
    const scheduled = d.state === 'agendada';
    return {
      ...d,
      notes: scheduled ? null : d.notes,
      payment: scheduled ? null : d.payment,
      address: full ? d.address : { alias: null, street: null, sector: d.address.sector, city: null, latitude: null, longitude: null },
      suggestedStaff: candidates.filter(suggested).map(({ staffId, firstNames, lastNames }) => ({ staffId, firstNames, lastNames })),
    };
  }

  async function reload(companyId: string, bookingId: string): Promise<CompanyBookingView> {
    const d = await deps.queries.detail(companyId, bookingId);
    if (!d) throw notFound();
    return view(companyId, d);
  }

  /** RN-04 y disponibilidad del personal elegido, con el personal ya serializado (409 con un motivo claro). */
  async function ensureAssignable(companyId: string, bookingId: string, staffId: string, tx: Transaction): Promise<void> {
    await deps.queries.lockStaff(staffId, tx);
    const [c] = await deps.queries.candidates(companyId, bookingId, deps.timeZone, staffId, tx);
    if (!c) throw new Conflict('El personal no pertenece a su empresa', 'staff_of_other_company');
    if (!c.verified) throw new Conflict('El personal todavía no está verificado (RN-04)', 'staff_not_verified');
    if (!c.active) throw new Conflict('El personal está suspendido', 'staff_inactive');
    if (!c.available) throw new Conflict('El personal no está disponible', 'staff_unavailable');
    if (c.busy) throw new Conflict('El personal ya tiene otra reserva en ese horario', 'staff_busy');
  }

  /**
   * Reserva de la empresa, bloqueada. BE-008 (decisión de Randy, 15-dic-2026): la `agendada` (sin pago) ya se ve, pero es solo de
   * consulta; cada operación sigue exigiendo `confirmada` y responde su 409 de siempre. Una empresa suspendida solo llega aquí por
   * la puerta `suspended-bookings`: con la política `mantener` y una reserva anterior a la suspensión (DEC-04); si no, 403.
   */
  async function locked(actor: ActorContext, companyId: string, bookingId: string, tx: Transaction) {
    const b = await deps.transitions.lockForCompany(companyId, bookingId, tx);
    if (!b) throw notFound();
    if (actor.companyStatus === 'suspended') {
      const suspension = await deps.companyStatus.suspension(companyId, tx);
      if (!suspension || suspension.policy !== 'mantener' || b.createdAt.getTime() >= suspension.since.getTime()) {
        throw new Forbidden('La empresa está suspendida: solo opera las reservas creadas antes de la suspensión', 'company_suspended');
      }
    }
    return b;
  }

  return {
    async list(actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const { page: _page, limit: _limit, ...filter } = q;
      const result = await deps.queries.list(ids(actor).companyId, filter, { limit: page.limit, offset: page.offset });
      return { ...result, page: page.page, limit: page.limit };
    },

    get: (actor, bookingId, onBehalf) => reload(ids(actor, onBehalf).companyId, bookingId),

    async assign(actor, bookingId, staffId, onBehalf) {
      const { companyId, managerId } = ids(actor, onBehalf);
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(actor, companyId, bookingId, tx);
        if (b.state !== 'confirmada') throw new Conflict('Solo se asigna personal a una reserva confirmada', 'booking_not_assignable');
        if (b.staffId) throw new Conflict('La reserva ya tiene personal: use reasignar', 'booking_already_assigned');
        await ensureAssignable(companyId, bookingId, staffId, tx);
        if (!(await deps.transitions.assignStaff(bookingId, staffId, managerId, tx))) throw new Conflict('La reserva cambió; intente de nuevo', 'booking_not_assignable');
        await deps.tracking.record({ bookingId, staffId, type: 'asignado' }, tx);
        await deps.enqueue({ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: bookingId, payload: { idPersonal: staffId } }, tx);
        await auditAdmin(actor, onBehalf, 'asignar_personal', bookingId, null, staffId, tx);
      });
      return reload(companyId, bookingId);
    },

    async reassign(actor, bookingId, staffId, reason, onBehalf) {
      const { companyId, managerId } = ids(actor, onBehalf);
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(actor, companyId, bookingId, tx);
        // DEC-03: la empresa decide la asignación; reasigna mientras la reserva siga confirmada (antes de que el personal
        // salga), haya confirmado la recepción o no. En camino o después, ya no.
        if (b.state !== 'confirmada') {
          throw new Conflict('Solo se reasigna una reserva confirmada, antes de que el personal salga', 'reassignment_not_allowed');
        }
        if (!b.staffId) throw new Conflict('La reserva todavía no tiene personal: use asignar', 'booking_not_assigned');
        if (b.staffId === staffId) throw new Conflict('Ese personal ya está asignado', 'same_staff');
        const previousStaffId = b.staffId;
        await ensureAssignable(companyId, bookingId, staffId, tx);
        if (!(await deps.transitions.reassignStaff(bookingId, staffId, managerId, tx))) throw new Conflict('La reserva cambió; intente de nuevo', 'reassignment_not_allowed');
        await deps.tracking.record({ bookingId, staffId, type: 'asignado' }, tx);
        await deps.enqueue({ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: bookingId, payload: { idPersonal: staffId, idPersonalAnterior: previousStaffId, reasignacion: true } }, tx);
        // El ER no tiene campo para el motivo: va al log de auditoría (D-24). El administrador lo deja en la bitácora (§3.4).
        if (onBehalf) await auditAdmin(actor, onBehalf, 'reasignar_personal', bookingId, previousStaffId, staffId, tx);
        else await deps.audit({ actor, action: 'reasignar_personal', entity: 'reserva', entityId: bookingId, detail: { motivo: reason, idPersonalAnterior: previousStaffId, idPersonalNuevo: staffId } }, tx);
      });
      return reload(companyId, bookingId);
    },

    async cancel(actor, bookingId, reason) {
      const { companyId, managerId } = ids(actor);
      if (!managerId) throw new NotFound('Recurso no encontrado');
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(actor, companyId, bookingId, tx);
        if (b.state !== 'confirmada') {
          throw new Conflict('La empresa solo cancela una reserva confirmada (antes de que el personal salga)', 'cancellation_not_allowed');
        }
        const done = await deps.transitions.cancelByCompany(bookingId, managerId, reason, tx);
        if (!done) throw new Conflict('La reserva cambió; intente de nuevo', 'cancellation_not_allowed');
        await deps.supply.releaseSlot(done.slotId, tx);
        // §7.4: cancelación por falta de personal → nada retenido, reembolso del 100 %.
        await deps.settlement.settle(bookingId, 0, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId, payload: { porEmpresa: true } }, tx);
      });
      return reload(companyId, bookingId);
    },
  };
}
