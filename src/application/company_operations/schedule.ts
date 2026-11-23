import type { AgendaQueries } from '../../domain/company_operations/repositories/agenda-queries.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { Reloj } from '../../shared/clock.js';
import { Conflicto, ErrorValidacion, NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { CatalogCompanySlots } from '../catalog/contract.js';
import type { AgendaView, ScheduleService } from './contract.js';

export interface ScheduleDeps {
  slots: CatalogCompanySlots;
  agenda: AgendaQueries;
  unitOfWork: UnidadDeTrabajo;
  clock: Reloj;
}

const DAY_MS = 86_400_000;
/** Rango máximo de un listado o de la agenda (P6): 31 días. */
const MAX_RANGE_DAYS = 31;
const VIEW_DAYS: Readonly<Record<AgendaView, number>> = { dia: 1, semana: 7, mes: 31 };
/** Un cupo dura como máximo un día. */
const MAX_SLOT_MS = DAY_MS;

/** Agenda y cupos de la empresa (CP4.3). */
export function createScheduleService(deps: ScheduleDeps): ScheduleService {
  const slotNotFound = () => new NoEncontrado('Cupo no encontrado', 'cupo_no_encontrado');

  function companyOf(actor: ActorContext): string {
    if (!actor.companyId) throw new NoEncontrado('Recurso no encontrado');
    return actor.companyId;
  }

  function range(from: Date | undefined, to: Date | undefined, defaultDays: number): { from: Date; to: Date } {
    const start = from ?? deps.clock.ahora();
    const end = to ?? new Date(start.getTime() + defaultDays * DAY_MS);
    if (end.getTime() <= start.getTime() || end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) {
      throw new ErrorValidacion(`Rango de fechas inválido (máximo ${MAX_RANGE_DAYS} días)`, undefined, 'rango_invalido');
    }
    return { from: start, to: end };
  }

  function validateTimes(startsAt: Date, endsAt: Date): void {
    if (endsAt.getTime() <= startsAt.getTime()) throw new ErrorValidacion('El fin del cupo debe ser posterior al inicio', undefined, 'cupo_invalido');
    if (endsAt.getTime() - startsAt.getTime() > MAX_SLOT_MS) throw new ErrorValidacion('Un cupo dura como máximo 24 horas', undefined, 'cupo_invalido');
    // RF-04: solo franjas futuras.
    if (startsAt.getTime() <= deps.clock.ahora().getTime()) throw new ErrorValidacion('El cupo debe empezar en el futuro', undefined, 'cupo_pasado');
  }

  return {
    async listSlots(actor, q) {
      const r = range(q.from, q.to, MAX_RANGE_DAYS);
      const page = normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });
      const result = await deps.slots.list(companyOf(actor), r, { limit: page.limite, offset: page.desplazamiento });
      return { ...result, page: page.pagina, limit: page.limite, ...r };
    },

    async createSlot(actor, slot) {
      const companyId = companyOf(actor);
      validateTimes(slot.startsAt, slot.endsAt);
      const created = await deps.unitOfWork.ejecutar((tx) => deps.slots.create(companyId, slot, tx));
      if (created === 'duplicate') throw new Conflicto('Ya hay un cupo en esa misma franja', 'cupo_duplicado');
      return created;
    },

    async updateSlot(actor, slotId, changes) {
      const companyId = companyOf(actor);
      if (changes.startsAt || changes.endsAt) {
        const current = await deps.slots.get(companyId, slotId);
        if (!current) throw slotNotFound();
        validateTimes(changes.startsAt ?? current.startsAt, changes.endsAt ?? current.endsAt);
      }
      const result = await deps.unitOfWork.ejecutar((tx) => deps.slots.update(companyId, slotId, changes, deps.clock.ahora(), tx));
      switch (result) {
        case 'not_found': throw slotNotFound();
        case 'past': throw new Conflicto('Un cupo que ya empezó no se modifica', 'cupo_pasado');
        case 'below_occupied': throw new Conflicto('La capacidad no puede ser menor que los lugares ya ocupados', 'capacidad_menor_que_ocupados');
        case 'has_bookings': throw new Conflicto('El cupo tiene reservas: no se puede cambiar su horario', 'cupo_con_reservas');
        case 'duplicate': throw new Conflicto('Ya hay un cupo en esa misma franja', 'cupo_duplicado');
        default: return result;
      }
    },

    async deleteSlot(actor, slotId) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.ejecutar((tx) => deps.slots.delete(companyId, slotId, tx));
      if (result === 'not_found') throw slotNotFound();
      if (result === 'has_bookings') throw new Conflicto('El cupo tiene reservas: no se puede borrar', 'cupo_con_reservas');
    },

    async agenda(actor, q) {
      const view = q.view ?? 'semana';
      const r = range(q.from, q.to, VIEW_DAYS[view]);
      const slots = await deps.agenda.agenda(companyOf(actor), r);
      // Las confirmadas sin personal: la empresa debe asignarlas (CP4.4).
      const unassigned = slots.flatMap((s) => s.bookings).filter((b) => b.state === 'confirmada' && !b.staff);
      return { ...r, view, slots, unassigned };
    },
  };
}
