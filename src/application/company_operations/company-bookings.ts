import type { CompanyBookingDetail, CompanyBookingQueries, StaffCandidate } from '../../domain/company_operations/repositories/company-booking-queries.js';
import type { Transaccion, UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CompanyBookingTransitions } from '../bookings/contract.js';
import type { CatalogBookingSupply } from '../catalog/contract.js';
import type { CancellationSettlement } from '../payments/contract.js';
import type { RecordTrackingEvents } from '../tracking/contract.js';
import type { CompanyBookingService, CompanyBookingView } from './contract.js';

export interface CompanyBookingDeps {
  queries: CompanyBookingQueries;
  transitions: CompanyBookingTransitions;
  tracking: RecordTrackingEvents;
  supply: Pick<CatalogBookingSupply, 'releaseSlot'>;
  settlement: CancellationSettlement;
  enqueue: EnqueueEvent;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
  /** Zona de los horarios semanales del personal. */
  timeZone: string;
}

/** Estados en los que la empresa ve la dirección completa (RS-18). */
const FULL_ADDRESS = new Set(['confirmada', 'en_camino', 'en_ejecucion', 'completada']);

const suggested = (c: StaffCandidate) => c.verified && c.active && c.available && c.hasCategory && c.scheduleFits && !c.busy;

/** Reservas de la empresa (CP4.4). Todas las escrituras van con la reserva bloqueada y el personal serializado. */
export function createCompanyBookingService(deps: CompanyBookingDeps): CompanyBookingService {
  const notFound = () => new NoEncontrado('Reserva no encontrada', 'reserva_no_encontrada');

  function ids(actor: ActorContext): { companyId: string; managerId: string } {
    if (!actor.companyId) throw new NoEncontrado('Recurso no encontrado');
    return { companyId: actor.companyId, managerId: actor.profileId };
  }

  async function view(companyId: string, d: CompanyBookingDetail, tx?: Transaccion): Promise<CompanyBookingView> {
    const full = FULL_ADDRESS.has(d.state);
    const candidates = d.state === 'confirmada' ? await deps.queries.candidates(companyId, d.bookingId, deps.timeZone, undefined, tx) : [];
    return {
      ...d,
      address: full ? d.address : { alias: null, street: null, sector: d.address.sector, city: null },
      suggestedStaff: candidates.filter(suggested).map(({ staffId, firstNames, lastNames }) => ({ staffId, firstNames, lastNames })),
    };
  }

  async function reload(companyId: string, bookingId: string): Promise<CompanyBookingView> {
    const d = await deps.queries.detail(companyId, bookingId);
    if (!d) throw notFound();
    return view(companyId, d);
  }

  /** RN-04 y disponibilidad del personal elegido, con el personal ya serializado (409 con un motivo claro). */
  async function ensureAssignable(companyId: string, bookingId: string, staffId: string, tx: Transaccion): Promise<void> {
    await deps.queries.lockStaff(staffId, tx);
    const [c] = await deps.queries.candidates(companyId, bookingId, deps.timeZone, staffId, tx);
    if (!c) throw new Conflicto('El personal no pertenece a su empresa', 'personal_de_otra_empresa');
    if (!c.verified) throw new Conflicto('El personal todavía no está verificado (RN-04)', 'personal_no_verificado');
    if (!c.active) throw new Conflicto('El personal está suspendido', 'personal_inactivo');
    if (!c.available) throw new Conflicto('El personal no está disponible', 'personal_no_disponible');
    if (c.busy) throw new Conflicto('El personal ya tiene otra reserva en ese horario', 'personal_ocupado');
  }

  /** Reserva visible y bloqueada; `agendada` (sin pago) no existe para la empresa. */
  async function locked(companyId: string, bookingId: string, tx: Transaccion) {
    const b = await deps.transitions.lockForCompany(companyId, bookingId, tx);
    if (!b || b.state === 'agendada') throw notFound();
    return b;
  }

  return {
    async list(actor, q) {
      const page = normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });
      const result = await deps.queries.list(ids(actor).companyId, q.state ? { state: q.state } : {}, { limit: page.limite, offset: page.desplazamiento });
      return { ...result, page: page.pagina, limit: page.limite };
    },

    get: (actor, bookingId) => reload(ids(actor).companyId, bookingId),

    async assign(actor, bookingId, staffId) {
      const { companyId, managerId } = ids(actor);
      await deps.unitOfWork.ejecutar(async (tx) => {
        const b = await locked(companyId, bookingId, tx);
        if (b.state !== 'confirmada') throw new Conflicto('Solo se asigna personal a una reserva confirmada', 'reserva_no_asignable');
        if (b.staffId) throw new Conflicto('La reserva ya tiene personal: use reasignar', 'reserva_ya_asignada');
        await ensureAssignable(companyId, bookingId, staffId, tx);
        if (!(await deps.transitions.assignStaff(bookingId, staffId, managerId, tx))) throw new Conflicto('La reserva cambió; intente de nuevo', 'reserva_no_asignable');
        await deps.tracking.record({ bookingId, staffId, type: 'asignado' }, tx);
        await deps.enqueue({ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: bookingId, payload: { idPersonal: staffId } }, tx);
      });
      return reload(companyId, bookingId);
    },

    async reassign(actor, bookingId, staffId, reason) {
      const { companyId, managerId } = ids(actor);
      await deps.unitOfWork.ejecutar(async (tx) => {
        const b = await locked(companyId, bookingId, tx);
        // D-29: solo tras la confirmación de recepción y mientras siga confirmada (antes de en_camino).
        if (b.state !== 'confirmada' || !b.receptionConfirmedAt) {
          throw new Conflicto('Solo se reasigna cuando el personal ya confirmó la recepción y la reserva sigue confirmada', 'reasignacion_no_permitida');
        }
        if (b.staffId === staffId) throw new Conflicto('Ese personal ya está asignado', 'mismo_personal');
        await ensureAssignable(companyId, bookingId, staffId, tx);
        if (!(await deps.transitions.reassignStaff(bookingId, staffId, managerId, tx))) throw new Conflicto('La reserva cambió; intente de nuevo', 'reasignacion_no_permitida');
        await deps.tracking.record({ bookingId, staffId, type: 'asignado' }, tx);
        await deps.enqueue({ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: bookingId, payload: { idPersonal: staffId, reasignacion: true } }, tx);
        // El ER no tiene campo para el motivo: va al log de auditoría (D-24).
        await deps.audit({ actor, action: 'reasignar_personal', entity: 'reserva', entityId: bookingId, detail: { motivo: reason, idPersonalNuevo: staffId } }, tx);
      });
      return reload(companyId, bookingId);
    },

    async cancel(actor, bookingId, reason) {
      const { companyId, managerId } = ids(actor);
      await deps.unitOfWork.ejecutar(async (tx) => {
        const b = await locked(companyId, bookingId, tx);
        if (b.state !== 'confirmada') {
          throw new Conflicto('La empresa solo cancela una reserva confirmada (antes de que el personal salga)', 'cancelacion_no_permitida');
        }
        const done = await deps.transitions.cancelByCompany(bookingId, managerId, reason, tx);
        if (!done) throw new Conflicto('La reserva cambió; intente de nuevo', 'cancelacion_no_permitida');
        await deps.supply.releaseSlot(done.slotId, tx);
        // §7.4: cancelación por falta de personal → nada retenido, reembolso del 100 %.
        await deps.settlement.settle(bookingId, 0, tx);
        await deps.enqueue({ eventType: 'reserva_cancelada', aggregate: 'reserva', aggregateId: bookingId, payload: { porEmpresa: true } }, tx);
      });
      return reload(companyId, bookingId);
    },
  };
}
