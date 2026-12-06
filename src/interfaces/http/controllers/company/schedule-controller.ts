import type { RequestHandler } from 'express';
import type { AgendaBooking, CompanySlot, ScheduleService } from '../../../../application/company_operations/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { slotChangeSchema, scheduleQuerySchema, companySlotsQuerySchema, newSlotSchema } from '../../schemas/company/schedule.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const toSlot = (s: CompanySlot & { warning?: 'capacity_exceeds_staff' }) => ({
  idCupo: s.slotId, inicio: s.startsAt.toISOString(), fin: s.endsAt.toISOString(), capacidad: s.capacity, ocupados: s.occupied,
  libres: Math.max(0, s.capacity - s.occupied), reservas: s.bookings,
  ...(s.warning ? { advertencia: 'La capacidad supera al personal disponible con horario compatible en esa franja' } : {}),
});
const toBooking = (b: AgendaBooking) => ({
  idReserva: b.bookingId, codigo: b.code, estado: b.state, fechaHora: b.startsAt.toISOString(), categoria: b.categoryName, sector: b.sector,
  personal: b.staff ? { idPersonal: b.staff.staffId, nombres: b.staff.firstNames, apellidos: b.staff.lastNames } : null,
});

type Handler = (svc: ScheduleService) => RequestHandler;

export const listSlotsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(companySlotsQuerySchema, req);
  const page = await svc.listSlots(getActor(res), {
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({ elementos: page.items.map(toSlot), pagina: page.page, limite: page.limit, total: page.total, desde: page.from.toISOString(), hasta: page.to.toISOString() });
};

export const createSlotController: Handler = (svc) => async (req, res) => {
  const b = parseBody(newSlotSchema, req);
  res.status(201).json(toSlot(await svc.createSlot(getActor(res), { startsAt: b.inicio, endsAt: b.fin, capacity: b.capacidad })));
};

export const updateSlotController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(slotChangeSchema, req);
  res.json(toSlot(await svc.updateSlot(getActor(res), id, {
    ...(b.inicio ? { startsAt: b.inicio } : {}), ...(b.fin ? { endsAt: b.fin } : {}), ...(b.capacidad !== undefined ? { capacity: b.capacidad } : {}),
  })));
};

export const deleteSlotController: Handler = (svc) => async (req, res) => {
  await svc.deleteSlot(getActor(res), resourceId(req));
  res.status(204).end();
};

export const scheduleController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(scheduleQuerySchema, req);
  const a = await svc.schedule(getActor(res), { ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...(q.vista ? { view: q.vista } : {}) });
  res.json({
    desde: a.from.toISOString(), hasta: a.to.toISOString(), vista: a.view,
    cupos: a.slots.map((s) => ({
      idCupo: s.slotId, inicio: s.startsAt.toISOString(), fin: s.endsAt.toISOString(), capacidad: s.capacity, ocupados: s.occupied,
      libres: Math.max(0, s.capacity - s.occupied), reservas: s.bookings.map(toBooking),
    })),
    sinAsignar: a.unassigned.map(toBooking),
  });
};
