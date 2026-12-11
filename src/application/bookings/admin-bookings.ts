import type { AdminBookingQueries } from '../../domain/bookings/repositories/admin-booking-queries.js';
import type { AdminBookingChanges, AdminBookingLock } from '../../domain/bookings/repositories/admin-bookings.js';
import type { BookingTransitions } from '../../domain/bookings/repositories/bookings.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { Clock } from '../../shared/clock.js';
import { Conflict, NotFound, ValidationError } from '../../shared/errors.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CompanyBookingService } from '../company_operations/contract.js';
import type { CancellationSettlement, CheckoutService, PaymentMethodService } from '../payments/contract.js';
import type { TicketAuthorLookup } from '../support/contract.js';
import type { AdminBookingService, AdminBookingView, BookingService } from './contract.js';

export interface AdminBookingManagementDeps {
  changes: AdminBookingChanges;
  queries: Pick<AdminBookingQueries, 'get'>;
  transitions: Pick<BookingTransitions, 'cancelFrom'>;
  /** D-2: el mismo caso de uso del hogar (retención, precios congelados) y el mismo cobro. */
  bookings: Pick<BookingService, 'book'>;
  checkout: Pick<CheckoutService, 'start'>;
  paymentMethods: Pick<PaymentMethodService, 'list'>;
  /** Asignar y reasignar: el caso de uso de la empresa, con sus validaciones (personal sugerido). */
  companyBookings: Pick<CompanyBookingService, 'get' | 'assign' | 'reassign'>;
  ticketAuthor: TicketAuthorLookup;
  /** Estado de la cuenta del hogar; null si no existe. */
  householdStatus: (householdId: string) => Promise<'active' | 'suspended' | 'invited' | null>;
  supply: Pick<CatalogBookingSupply, 'slotCompany' | 'slotStart' | 'occupySlot' | 'releaseSlot'>;
  /** D-3: ¿el personal puede en la franja del cupo que tiene ahora la reserva? (horario semanal y sin otra reserva encima). */
  staffFits: (companyId: string, bookingId: string, staffId: string, tx: Transaction) => Promise<boolean>;
  settlement: CancellationSettlement;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  clock: Clock;
}

/** Estados en los que la reserva sigue viva y puede estar marcada para revisión (M-016). */
const LIVE = ['confirmada', 'en_camino', 'en_ejecucion'] as const;
/** D-3: solo se reprograma antes de que el personal salga. */
const RESCHEDULABLE = ['agendada', 'confirmada'] as const;

const notFound = () => new NotFound('Reserva no encontrada', 'booking_not_found');
const field = (campo: string, problema: string, code: string, message: string) => new ValidationError(message, { campos: [{ campo, problema }] }, code);

/**
 * Gestión de reservas del administrador (BACKEND-3 G6, §3.1). Crear, asignar y reasignar llaman al mismo caso de uso que
 * el hogar o la empresa; reprogramar (D-3) y resolver la revisión son del administrador. Cada escritura deja la
 * bitácora con el motivo en la misma transacción; ninguna toca los precios congelados (§3.5).
 */
export function createAdminBookingManagementService(deps: AdminBookingManagementDeps): Omit<AdminBookingService, 'cancel'> {
  /** El detalle del administrador. Las escrituras son de superadmin y operaciones: ven la dirección completa (RS-18). */
  async function detail(bookingId: string): Promise<AdminBookingView> {
    const d = await deps.queries.get(bookingId);
    if (!d) throw notFound();
    return d;
  }

  async function locked(bookingId: string, tx: Transaction): Promise<AdminBookingLock> {
    const b = await deps.changes.lockForAdmin(bookingId, tx);
    if (!b) throw notFound();
    return b;
  }

  /** La reserva para operar a nombre de su empresa; `agendada` (sin pago) todavía no se asigna. */
  async function forAssignment(bookingId: string) {
    const d = await detail(bookingId);
    if (d.state === 'agendada') throw new Conflict('Solo se asigna personal a una reserva confirmada', 'booking_not_assignable');
    return d;
  }

  return {
    async create(actor, input, reason, key) {
      const status = await deps.householdStatus(input.householdId);
      if (!status) throw new NotFound('Hogar no encontrado', 'household_not_found');
      if (status !== 'active') throw new Conflict('La cuenta del hogar no está activa', 'household_inactive');

      // D-2: el ticket de la solicitud del cliente, abierto por ese hogar.
      const ticket = await deps.ticketAuthor(input.ticketId);
      if (!ticket) throw new NotFound('Ticket no encontrado', 'ticket_not_found');
      if (ticket.householdId !== input.householdId) {
        throw new Conflict('El ticket no lo abrió este hogar: se necesita el ticket de su solicitud', 'ticket_not_related');
      }

      // D-2: se cobra con un método que el hogar ya guardó; sin ninguno no se puede crear.
      const onBehalf = { profileId: input.householdId, reason };
      const methods = await deps.paymentMethods.list(actor, onBehalf);
      if (methods.length === 0) throw new Conflict('El hogar no tiene métodos de pago guardados', 'no_saved_payment_method');
      if (!methods.some((m) => m.paymentMethodId === input.paymentMethodId)) throw new NotFound('Método de pago no encontrado', 'payment_method_not_found');

      // La empresa sale del cupo; un cupo que no existe es lo mismo que uno sin lugar para el hogar.
      const companyId = await deps.supply.slotCompany(input.slotId);
      if (!companyId) throw new Conflict('El cupo ya no está disponible', 'slot_unavailable');

      const { booking } = await deps.bookings.book(actor, {
        companyId, categoryId: input.categoryId, slotId: input.slotId, addressId: input.addressId, addonIds: input.addonIds,
        ...(input.rooms !== undefined ? { rooms: input.rooms } : {}), ...(input.notes ? { notes: input.notes } : {}),
      }, key, { ...onBehalf, ticketId: input.ticketId });
      const session = await deps.checkout.start(actor, booking.bookingId, { paymentMethodId: input.paymentMethodId }, key, onBehalf);
      return { booking: await detail(booking.bookingId), payment: { reference: session.reference, payUrl: session.payUrl, expiresAt: session.expiresAt } };
    },

    async suggestedStaff(actor, bookingId) {
      const d = await detail(bookingId);
      if (d.state !== 'confirmada') return [];
      const view = await deps.companyBookings.get(actor, bookingId, { companyId: d.companyId, reason: '' });
      return view.suggestedStaff;
    },

    async assign(actor, bookingId, staffId, reason) {
      const d = await forAssignment(bookingId);
      await deps.companyBookings.assign(actor, bookingId, staffId, { companyId: d.companyId, reason });
      return detail(bookingId);
    },

    async reassign(actor, bookingId, staffId, reason) {
      const d = await forAssignment(bookingId);
      await deps.companyBookings.reassign(actor, bookingId, staffId, reason, { companyId: d.companyId, reason });
      return detail(bookingId);
    },

    async reschedule(actor, bookingId, input, reason) {
      const staffUnassigned = await deps.unitOfWork.run(async (tx) => {
        const b = await locked(bookingId, tx);
        if (!(RESCHEDULABLE as readonly string[]).includes(b.state)) {
          throw new Conflict('Solo se reprograma una reserva agendada o confirmada', 'reschedule_not_allowed');
        }
        // D-3 (DEC-13): solo a solicitud del hogar o de la empresa de esta reserva, con el ticket de la solicitud.
        const ticket = await deps.ticketAuthor(input.ticketId, tx);
        if (!ticket) throw new NotFound('Ticket no encontrado', 'ticket_not_found');
        const fromParty = (ticket.householdId !== null && ticket.householdId === b.householdId) || (ticket.companyId !== null && ticket.companyId === b.companyId);
        if (!fromParty || (ticket.bookingId !== null && ticket.bookingId !== bookingId)) {
          throw new Conflict('El ticket no es del hogar ni de la empresa de esta reserva', 'ticket_not_related');
        }
        if (input.slotId === b.slotId) throw new Conflict('La reserva ya está en ese cupo', 'same_slot');

        // El cupo nuevo debe ser de la misma empresa, futuro y con lugar; el viejo se libera. El precio no cambia.
        const startsAt = await deps.supply.slotStart(input.slotId, b.companyId);
        if (!startsAt) throw new Conflict('El cupo ya no está disponible', 'slot_unavailable');
        await deps.supply.releaseSlot(b.slotId, tx);
        if (!(await deps.changes.reschedule(bookingId, input.slotId, startsAt, tx))) {
          throw new Conflict('La reserva cambió de estado; intente de nuevo', 'reschedule_not_allowed');
        }
        if (!(await deps.supply.occupySlot(input.slotId, b.companyId, startsAt, tx))) throw new Conflict('El cupo ya no está disponible', 'slot_unavailable');

        // D-3: si el personal no puede en el horario nuevo, se le quita la asignación para que la empresa asigne de nuevo.
        let unassigned = false;
        if (b.staffId && b.state === 'confirmada' && !(await deps.staffFits(b.companyId, bookingId, b.staffId, tx))) {
          unassigned = await deps.changes.unassignStaff(bookingId, tx);
        }
        await deps.enqueue({
          eventType: 'reserva_reprogramada', aggregate: 'reserva', aggregateId: bookingId,
          payload: { fechaHora: startsAt.toISOString(), ...(unassigned && b.staffId ? { idPersonalAnterior: b.staffId } : {}) },
        }, tx);
        await deps.audit({
          actor, action: 'reprogramar_reserva', entity: 'reserva', entityId: bookingId, reason,
          previousValue: JSON.stringify({ idCupo: b.slotId, fechaHora: b.startsAt.toISOString(), idPersonal: b.staffId }),
          newValue: JSON.stringify({ idCupo: input.slotId, fechaHora: startsAt.toISOString(), idPersonal: unassigned ? null : b.staffId }),
          detail: { idTicket: input.ticketId },
        }, tx);
        return unassigned;
      });
      return { ...(await detail(bookingId)), staffUnassigned };
    },

    async resolveReview(actor, bookingId, input, reason) {
      const refundCents = await deps.unitOfWork.run(async (tx) => {
        const b = await locked(bookingId, tx);
        if (!b.requiresReview) throw new Conflict('La reserva no está marcada para revisión', 'booking_not_in_review');
        if (!(LIVE as readonly string[]).includes(b.state)) throw new Conflict('La reserva ya está cerrada', 'review_resolution_not_allowed');

        if (input.action === 'completar') {
          const floor = b.startedAt ?? b.startsAt;
          if (input.endedAt.getTime() > deps.clock.now().getTime()) {
            throw field('horaFinReal', 'No puede ser futura', 'invalid_end_time', 'La hora de fin real no puede ser futura');
          }
          if (input.endedAt.getTime() <= floor.getTime()) {
            throw field('horaFinReal', 'Debe ser posterior al inicio del servicio', 'invalid_end_time', 'La hora de fin real debe ser posterior al inicio del servicio');
          }
          if (!(await deps.changes.completeReviewed(bookingId, input.endedAt, tx))) {
            throw new Conflict('La reserva cambió de estado; intente de nuevo', 'review_resolution_not_allowed');
          }
          await deps.enqueue({ eventType: 'servicio_completado', aggregate: 'reserva', aggregateId: bookingId, payload: { porRevision: true } }, tx);
          await deps.audit({
            actor, action: 'resolver_revision_reserva', entity: 'reserva', entityId: bookingId, reason,
            previousValue: JSON.stringify({ estado: b.state, requiereRevision: true }),
            newValue: JSON.stringify({ accion: 'completar', estado: 'completada', horaFinReal: input.endedAt.toISOString(), requiereRevision: false }),
          }, tx);
          return 0;
        }

        // Cancelar: reembolso total o parcial de lo cobrado; lo que no se reembolsa queda retenido para la empresa.
        const charged = (await deps.settlement.approvedCharge(bookingId, tx))?.chargedCents ?? 0;
        if (input.refundCents > charged) {
          throw field('montoReembolsoCentavos', `No puede superar lo cobrado (${charged})`, 'invalid_refund_amount', 'El reembolso no puede superar lo cobrado');
        }
        const done = await deps.transitions.cancelFrom(bookingId, LIVE, reason, tx);
        if (!done) throw new Conflict('La reserva cambió de estado; intente de nuevo', 'review_resolution_not_allowed');
        await deps.supply.releaseSlot(done.slotId, tx);
        const settled = await deps.settlement.settle(bookingId, charged - input.refundCents, tx);
        await deps.changes.clearReview(bookingId, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId, payload: { porIntervencion: true } }, tx);
        await deps.audit({
          actor, action: 'resolver_revision_reserva', entity: 'reserva', entityId: bookingId, reason,
          previousValue: JSON.stringify({ estado: b.state, requiereRevision: true }),
          newValue: JSON.stringify({ accion: 'cancelar', estado: 'cancelada', reembolsoCentavos: settled.refundCents, requiereRevision: false }),
        }, tx);
        return settled.refundCents;
      });
      return { ...(await detail(bookingId)), refundCents };
    },

    async update(actor, bookingId, changes, reason) {
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(bookingId, tx);
        if (b.state === 'completada' || b.state === 'cancelada') throw new Conflict('La reserva ya está cerrada', 'booking_closed');
        if (!(await deps.changes.setNotes(bookingId, changes.instructions, tx))) throw new Conflict('La reserva ya está cerrada', 'booking_closed');
        await deps.audit({
          actor, action: 'editar_reserva', entity: 'reserva', entityId: bookingId, reason,
          previousValue: JSON.stringify({ instrucciones: b.notes }), newValue: JSON.stringify({ instrucciones: changes.instructions }),
        }, tx);
      });
      return detail(bookingId);
    },
  };
}
