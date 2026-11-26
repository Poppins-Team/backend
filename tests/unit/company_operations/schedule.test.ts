import { describe, expect, it } from 'vitest';
import { createScheduleService } from '../../../src/application/company_operations/schedule.js';
import type { CompanySlot, CompanySlots } from '../../../src/domain/catalog/repositories/company-slots.js';
import type { AgendaSlot } from '../../../src/domain/company_operations/repositories/agenda-queries.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';

/** Agenda y cupos (CP4.3) con dobles. */
const NOW = new Date('2030-01-01T12:00:00Z');
const H = 3_600_000;
const actor: ActorContext = { authId: 'a-1', role: 'responsable', profileId: 'r-1', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified' };

function setup(updateResult: Awaited<ReturnType<CompanySlots['update']>> = 'not_found', agendaSlots: AgendaSlot[] = []) {
  const calls: { list: { from: Date; to: Date; limit: number; offset: number }[]; agenda: { from: Date; to: Date }[] } = { list: [], agenda: [] };
  const slot: CompanySlot = { slotId: 'c-1', startsAt: new Date(NOW.getTime() + 24 * H), endsAt: new Date(NOW.getTime() + 27 * H), capacity: 2, occupied: 1, bookings: 1 };
  const svc = createScheduleService({
    slots: {
      list: async (_c, r, p) => { calls.list.push({ ...r, ...p }); return { items: [], total: 0 }; },
      get: async (_c, id) => (id === 'c-1' ? slot : null),
      create: async (_c, s) => (s.startsAt.getTime() === slot.startsAt.getTime() ? 'duplicate' : { ...slot, ...s, slotId: 'c-2', occupied: 0, bookings: 0 }),
      update: async () => updateResult,
      delete: async (_c, id) => (id === 'c-1' ? 'has_bookings' : 'not_found'),
    },
    agenda: { agenda: async (_c, r) => { calls.agenda.push(r); return agendaSlots; } },
    unitOfWork: { ejecutar: (work) => work({ tipo: 'transaccion' } as never) },
    clock: { ahora: () => NOW },
  });
  return { svc, calls, slot };
}

describe('agenda y cupos', () => {
  it('PR-43-001 · un cupo debe ser futuro, terminar después de empezar y durar como máximo 24 h; una franja repetida es 409 cupo_duplicado [RF-04, S9]', async () => {
    const { svc, slot } = setup();
    const at = (h: number) => new Date(NOW.getTime() + h * H);
    await expect(svc.createSlot(actor, { startsAt: at(-1), endsAt: at(1), capacity: 1 })).rejects.toMatchObject({ estadoHttp: 400, codigo: 'cupo_pasado' });
    await expect(svc.createSlot(actor, { startsAt: at(5), endsAt: at(5), capacity: 1 })).rejects.toMatchObject({ estadoHttp: 400, codigo: 'cupo_invalido' });
    await expect(svc.createSlot(actor, { startsAt: at(5), endsAt: at(30), capacity: 1 })).rejects.toMatchObject({ estadoHttp: 400, codigo: 'cupo_invalido' });
    await expect(svc.createSlot(actor, { startsAt: slot.startsAt, endsAt: slot.endsAt, capacity: 1 })).rejects.toMatchObject({ estadoHttp: 409, codigo: 'cupo_duplicado' });
    expect(await svc.createSlot(actor, { startsAt: at(48), endsAt: at(50), capacity: 3 })).toMatchObject({ slotId: 'c-2', capacity: 3 });
  });

  it('PR-43-002 · los resultados del repositorio se traducen: capacidad menor que ocupados, cupo con reservas, pasado y franja repetida → 409; inexistente → 404; borrar con reservas → 409 [S9, RF-04]', async () => {
    const cases = [
      ['below_occupied', 'capacidad_menor_que_ocupados'], ['has_bookings', 'cupo_con_reservas'], ['past', 'cupo_pasado'], ['duplicate', 'cupo_duplicado'],
    ] as const;
    for (const [result, code] of cases) {
      await expect(setup(result).svc.updateSlot(actor, 'c-1', { capacity: 1 })).rejects.toMatchObject({ estadoHttp: 409, codigo: code });
    }
    await expect(setup('not_found').svc.updateSlot(actor, 'c-9', { capacity: 1 })).rejects.toMatchObject({ estadoHttp: 404, codigo: 'cupo_no_encontrado' });
    await expect(setup().svc.updateSlot(actor, 'c-9', { startsAt: new Date(NOW.getTime() + 50 * H) })).rejects.toMatchObject({ estadoHttp: 404 });
    await expect(setup().svc.deleteSlot(actor, 'c-1')).rejects.toMatchObject({ estadoHttp: 409, codigo: 'cupo_con_reservas' });
    await expect(setup().svc.deleteSlot(actor, 'c-9')).rejects.toMatchObject({ estadoHttp: 404 });
  });

  it('PR-43-003 · rangos: el listado va por defecto de ahora a 31 días y pagina con P6 (20 por defecto, máximo 50); la agenda usa 1, 7 o 31 días según la vista; más de 31 días es 400 [P6]', async () => {
    const { svc, calls } = setup();
    await svc.listSlots(actor, {});
    await svc.listSlots(actor, { limit: 500, page: 2 });
    expect(calls.list[0]).toMatchObject({ from: NOW, to: new Date(NOW.getTime() + 31 * 24 * H), limit: 20, offset: 0 });
    expect(calls.list[1]).toMatchObject({ limit: 50, offset: 50 });
    for (const [view, days] of [['dia', 1], ['semana', 7], ['mes', 31]] as const) {
      const r = await svc.agenda(actor, { view });
      expect(r.to.getTime() - r.from.getTime()).toBe(days * 24 * H);
    }
    expect((await svc.agenda(actor, {})).view).toBe('semana');
    await expect(svc.agenda(actor, { from: NOW, to: new Date(NOW.getTime() + 32 * 24 * H) })).rejects.toMatchObject({ estadoHttp: 400, codigo: 'rango_invalido' });
    await expect(svc.listSlots(actor, { from: NOW, to: NOW })).rejects.toMatchObject({ estadoHttp: 400 });
  });

  it('PR-43-004 · la agenda separa las confirmadas sin personal asignado (sinAsignar) [RF-08, CP4.4]', async () => {
    const booking = (id: string, state: 'confirmada' | 'en_camino', staff: boolean) => ({
      bookingId: id, code: id, state, startsAt: NOW, categoryName: 'General', sector: 'Naco',
      staff: staff ? { staffId: 's-1', firstNames: 'Ana', lastNames: 'Gómez' } : null,
    });
    const { svc } = setup('not_found', [{
      slotId: 'c-1', startsAt: NOW, endsAt: NOW, capacity: 3, occupied: 3,
      bookings: [booking('r-1', 'confirmada', false), booking('r-2', 'confirmada', true), booking('r-3', 'en_camino', true)],
    }]);
    expect((await svc.agenda(actor, {})).unassigned.map((b) => b.bookingId)).toEqual(['r-1']);
  });
});
