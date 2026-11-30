import type { Request, RequestHandler } from 'express';
import type { FieldOperationsService, StaffAssignmentSummary, StaffAssignmentView } from '../../../../application/bookings/contract.js';
import type { Incident } from '../../../../application/support/contract.js';
import { uploadedFiles } from '../../middlewares/uploads.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  EVIDENCE_FIELD, fieldActionSchema, completeSchema, assignmentsQuerySchema, incidentsQuerySchema, startTripSchema,
  newIncidentSchema,
} from '../../schemas/staff/field-operations.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;

const toSummary = (a: StaffAssignmentSummary) => ({
  idReserva: a.bookingId, codigo: a.code, estado: a.state, inicio: a.startsAt.toISOString(), fin: a.endsAt.toISOString(),
  categoria: a.categoryName, empresa: a.companyName, sector: a.sector, horaLlegada: iso(a.arrivedAt), horaInicio: iso(a.startedAt),
});

const toView = (a: StaffAssignmentView) => ({
  ...toSummary(a),
  direccion: { alias: a.address.alias, calle: a.address.street, sector: a.address.sector, ciudad: a.address.city, latitud: a.address.latitude, longitud: a.address.longitude },
  cantidadHabitaciones: a.rooms, indicaciones: a.notes, adicionales: a.addons,
  fechaAsignacion: iso(a.assignedAt), fechaConfirmacionRecepcion: iso(a.receptionConfirmedAt),
  horaFinReal: iso(a.currentEnd), notasCierre: a.closingNotes, evidencias: a.evidenceUrls,
});

const toIncident = (i: Incident) => ({
  idIncidencia: i.incidentId, idReserva: i.bookingId, codigoReserva: i.bookingCode, tipo: i.type, descripcion: i.description,
  estado: i.state, fechaCreacion: i.createdAt.toISOString(), fechaResolucion: iso(i.resolvedAt),
});

type Handler = (svc: FieldOperationsService) => RequestHandler;

const paging = (q: { pagina?: number | undefined; limite?: number | undefined }) => ({
  ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
});

export const listAssignmentsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(assignmentsQuerySchema, req);
  const page = await svc.list(getActor(res), { ...(q.estado ? { state: q.estado } : {}), ...paging(q) });
  res.json({ elementos: page.items.map(toSummary), pagina: page.page, limite: page.limit, total: page.total });
};

export const getAssignmentController: Handler = (svc) => async (req, res) => {
  res.json(toView(await svc.get(getActor(res), resourceId(req))));
};

export const confirmReceptionController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(fieldActionSchema, req);
  res.json(toView(await svc.confirmReception(getActor(res), id)));
};

export const startTripController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(startTripSchema, req);
  res.json(toView(await svc.startTrip(getActor(res), id, b.etaMinutos)));
};

export const registerArrivalController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(fieldActionSchema, req);
  res.json(toView(await svc.registerArrival(getActor(res), id)));
};

export const startCleaningController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(fieldActionSchema, req);
  res.json(toView(await svc.startCleaning(getActor(res), id)));
};

/** Multipart: hasta 5 fotos en `fotos` y el texto `notasCierre`. La cantidad la valida el caso de uso (tras la propiedad). */
export const completeController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  // multer deja los campos de texto en un objeto sin prototipo: se copia a uno normal antes de validar.
  const b = parseBody(completeSchema, { body: { ...(req.body ?? {}) } } as Request);
  res.json(toView(await svc.complete(getActor(res), id, { closingNotes: b.notasCierre ?? null, photos: uploadedFiles(req, EVIDENCE_FIELD) })));
};

export const reportIncidentController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(newIncidentSchema, req);
  res.status(201).json(toIncident(await svc.reportIncident(getActor(res), id, { type: b.tipo, description: b.descripcion })));
};

export const listIncidentsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(incidentsQuerySchema, req);
  const page = await svc.listIncidents(getActor(res), { ...(q.estado ? { state: q.estado } : {}), ...paging(q) });
  res.json({ elementos: page.items.map(toIncident), pagina: page.page, limite: page.limit, total: page.total });
};
