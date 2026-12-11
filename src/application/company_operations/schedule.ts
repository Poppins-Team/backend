import { companyOwnerOf } from '../../domain/administration/on-behalf.js';
import type { ScheduleQueries } from '../../domain/company_operations/repositories/agenda-queries.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Clock } from '../../shared/clock.js';
import { Conflict, ValidationError, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { RecordAudit } from '../audit/contract.js';
import type { CatalogCompanySlots, CompanySlot, OnBehalfOfCompany } from '../catalog/contract.js';
import type { ScheduleView, ScheduleService } from './contract.js';

export interface ScheduleDeps {
  slots: CatalogCompanySlots;
  schedule: ScheduleQueries;
  unitOfWork: UnitOfWork;
  clock: Clock;
  /** BACKEND-3 G4: bitácora de las escrituras del administrador. */
  audit?: RecordAudit;
}

const slotValue = (s: Pick<CompanySlot, 'startsAt' | 'endsAt' | 'capacity'>) =>
  JSON.stringify({ inicio: s.startsAt.toISOString(), fin: s.endsAt.toISOString(), capacidad: s.capacity });

const DAY_MS = 86_400_000;
/** Rango máximo de un listado o de la agenda (P6): 31 días. */
const MAX_RANGE_DAYS = 31;
const VIEW_DAYS: Readonly<Record<ScheduleView, number>> = { dia: 1, semana: 7, mes: 31 };
/** Un cupo dura como máximo un día. */
const MAX_SLOT_MS = DAY_MS;

/** Agenda y cupos de la empresa (CP4.3). */
export function createScheduleService(deps: ScheduleDeps): ScheduleService {
  /** DEC-16: la capacidad que supera al personal asignable de la franja se avisa; no se bloquea. */
  async function withWarning<T extends { startsAt: Date; endsAt: Date; capacity: number }>(companyId: string, slot: T): Promise<T & { warning?: 'capacity_exceeds_staff' }> {
    const staff = await deps.schedule.assignableStaff(companyId, slot.startsAt, slot.endsAt);
    return slot.capacity > staff ? { ...slot, warning: 'capacity_exceeds_staff' } : slot;
  }

  const slotNotFound = () => new NotFound('Cupo no encontrado', 'slot_not_found');

  /** La empresa del responsable, o la indicada por el administrador (G4). */
  const companyOf = companyOwnerOf;

  /** La fila de bitácora de una escritura del administrador; nada si actúa el propio responsable (§3.4). */
  async function auditAdmin(
    actor: ActorContext, onBehalf: OnBehalfOfCompany | undefined, tx: Transaction,
    event: { action: string; entityId: string; previousValue?: string | null; newValue?: string | null },
  ): Promise<void> {
    if (!onBehalf) return;
    if (!deps.audit) throw new Error('audit no configurado');
    await deps.audit({ actor, entity: 'cupo', ...event, reason: onBehalf.reason, detail: { idEmpresa: onBehalf.companyId } }, tx);
  }

  function range(from: Date | undefined, to: Date | undefined, defaultDays: number): { from: Date; to: Date } {
    const start = from ?? deps.clock.now();
    const end = to ?? new Date(start.getTime() + defaultDays * DAY_MS);
    if (end.getTime() <= start.getTime() || end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) {
      throw new ValidationError(`Rango de fechas inválido (máximo ${MAX_RANGE_DAYS} días)`, undefined, 'invalid_range');
    }
    return { from: start, to: end };
  }

  function validateTimes(startsAt: Date, endsAt: Date): void {
    if (endsAt.getTime() <= startsAt.getTime()) throw new ValidationError('El fin del cupo debe ser posterior al inicio', undefined, 'invalid_slot');
    if (endsAt.getTime() - startsAt.getTime() > MAX_SLOT_MS) throw new ValidationError('Un cupo dura como máximo 24 horas', undefined, 'invalid_slot');
    // RF-04: solo franjas futuras.
    if (startsAt.getTime() <= deps.clock.now().getTime()) throw new ValidationError('El cupo debe empezar en el futuro', undefined, 'slot_in_past');
  }

  return {
    async listSlots(actor, q, onBehalf) {
      const r = range(q.from, q.to, MAX_RANGE_DAYS);
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const result = await deps.slots.list(companyOf(actor, onBehalf), r, { limit: page.limit, offset: page.offset });
      return { ...result, page: page.page, limit: page.limit, ...r };
    },

    async createSlot(actor, slot, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      validateTimes(slot.startsAt, slot.endsAt);
      const created = await deps.unitOfWork.run(async (tx) => {
        const c = await deps.slots.create(companyId, slot, tx);
        if (c !== 'duplicate') await auditAdmin(actor, onBehalf, tx, { action: 'crear_cupo', entityId: c.slotId, newValue: slotValue(c) });
        return c;
      });
      if (created === 'duplicate') throw new Conflict('Ya hay un cupo en esa misma franja', 'duplicate_slot');
      return withWarning(companyId, created);
    },

    async updateSlot(actor, slotId, changes, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const current = changes.startsAt || changes.endsAt || onBehalf ? await deps.slots.get(companyId, slotId) : null;
      if (changes.startsAt || changes.endsAt) {
        if (!current) throw slotNotFound();
        validateTimes(changes.startsAt ?? current.startsAt, changes.endsAt ?? current.endsAt);
      }
      const result = await deps.unitOfWork.run(async (tx) => {
        const r = await deps.slots.update(companyId, slotId, changes, deps.clock.now(), tx);
        if (typeof r !== 'string') {
          await auditAdmin(actor, onBehalf, tx, { action: 'editar_cupo', entityId: slotId, previousValue: current ? slotValue(current) : null, newValue: slotValue(r) });
        }
        return r;
      });
      switch (result) {
        case 'not_found': throw slotNotFound();
        case 'past': throw new Conflict('Un cupo que ya empezó no se modifica', 'slot_in_past');
        case 'below_occupied': throw new Conflict('La capacidad no puede ser menor que los lugares ya ocupados', 'capacity_below_occupied');
        case 'has_bookings': throw new Conflict('El cupo tiene reservas: no se puede cambiar su horario', 'slot_has_bookings');
        case 'duplicate': throw new Conflict('Ya hay un cupo en esa misma franja', 'duplicate_slot');
        default: return withWarning(companyId, result);
      }
    },

    async deleteSlot(actor, slotId, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const current = onBehalf ? await deps.slots.get(companyId, slotId) : null;
      const result = await deps.unitOfWork.run(async (tx) => {
        const r = await deps.slots.delete(companyId, slotId, tx);
        if (r === 'deleted') await auditAdmin(actor, onBehalf, tx, { action: 'eliminar_cupo', entityId: slotId, previousValue: current ? slotValue(current) : null });
        return r;
      });
      if (result === 'not_found') throw slotNotFound();
      if (result === 'has_bookings') throw new Conflict('El cupo tiene reservas: no se puede borrar', 'slot_has_bookings');
    },

    async schedule(actor, q) {
      const view = q.view ?? 'semana';
      const r = range(q.from, q.to, VIEW_DAYS[view]);
      const slots = await deps.schedule.schedule(companyOf(actor, undefined), r);
      // Las confirmadas sin personal: la empresa debe asignarlas (CP4.4).
      const unassigned = slots.flatMap((s) => s.bookings).filter((b) => b.state === 'confirmada' && !b.staff);
      return { ...r, view, slots, unassigned };
    },
  };
}
