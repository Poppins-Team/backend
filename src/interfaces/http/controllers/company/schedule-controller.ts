import type { RequestHandler } from 'express';
import type { AgendaBooking, CompanySlot, ScheduleService } from '../../../../application/company_operations/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { OWN_COMPANY, type CompanyScope } from './company-scope.js';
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

/** BACKEND-3 G4: con `at` los cupos sirven también a la ruta del administrador. */
type Handler = (svc: ScheduleService, at?: CompanyScope) => RequestHandler;

export const listSlotsController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const q = parseQuery(companySlotsQuerySchema, req);
  const onBehalf = await at.onBehalf(req, res);
  const page = await svc.listSlots(getActor(res), {
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  }, onBehalf);
  res.json({ elementos: page.items.map(toSlot), pagina: page.page, limite: page.limit, total: page.total, desde: page.from.toISOString(), hasta: page.to.toISOString() });
};

export const createSlotController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const b = parseBody(newSlotSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.status(201).json(toSlot(await svc.createSlot(getActor(res), { startsAt: b.inicio, endsAt: b.fin, capacity: b.capacidad }, onBehalf)));
};

export const updateSlotController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const id = resourceId(req, at.param);
  const b = parseBody(slotChangeSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.json(toSlot(await svc.updateSlot(getActor(res), id, {
    ...(b.inicio ? { startsAt: b.inicio } : {}), ...(b.fin ? { endsAt: b.fin } : {}), ...(b.capacidad !== undefined ? { capacity: b.capacidad } : {}),
  }, onBehalf)));
};

export const deleteSlotController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  await svc.deleteSlot(getActor(res), resourceId(req, at.param), onBehalf);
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
