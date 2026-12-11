import type { Request, RequestHandler } from 'express';
import type { Manager, StaffDetail, StaffView, TeamService } from '../../../../application/company_operations/contract.js';
import { ValidationError } from '../../../../shared/errors.js';
import { uploadedFile } from '../../middlewares/uploads.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { OWN_COMPANY, type CompanyScope } from './company-scope.js';
import {
  ownAvailabilitySchema, staffChangeSchema, staffCredentialsSchema, inviteManagerSchema, newStaffSchema, STAFF_DOCUMENT_FIELDS, STAFF_PHOTO_FIELD,
} from '../../schemas/company/team.schema.js';
import { parseBody } from '../../validation.js';

export const toManager = (m: Manager) => ({
  idResponsable: m.managerId, nombres: m.firstNames, apellidos: m.lastNames, correo: m.email, telefono: m.phone,
  estado: m.accountStatus, fechaInvitacion: m.invitedAt.toISOString(), fechaActivacion: m.activatedAt?.toISOString() ?? null,
});
const toStaff = (s: StaffView) => ({
  idPersonal: s.staffId, nombres: s.firstNames, apellidos: s.lastNames, correo: s.email, fotoUrl: s.photoUrl,
  zona: { idZona: s.zoneId, nombre: s.zoneName }, estadoCuenta: s.accountStatus, estadoVerificacion: s.verificationStatus,
  estadoDisponibilidad: s.availability, asignable: s.assignable, fechaCreacion: s.createdAt.toISOString(),
});
const toDetail = (s: StaffDetail) => ({
  ...toStaff(s),
  categorias: s.categoryIds,
  horarios: s.schedule.map((h) => ({ dia: h.day, horaInicio: h.start, horaFin: h.end })),
  verificaciones: s.verifications.map((v) => ({
    idVerificacion: v.verificationId, estado: v.state, observaciones: v.observations, fechaEnvio: v.submittedAt.toISOString(),
    fechaDecision: v.decidedAt?.toISOString() ?? null, documentos: v.documentTypes,
  })),
});
const staffDocuments = (req: Request) => STAFF_DOCUMENT_FIELDS.flatMap((type) => {
  const content = uploadedFile(req, type);
  return content ? [{ type, content }] : [];
});

type Handler = (svc: TeamService) => RequestHandler;

/** BACKEND-3 G4: con `at` la lista sirve también a `GET /admin/empresas/:id/responsables`. */
export const listManagersController = (svc: TeamService, at: CompanyScope = OWN_COMPANY): RequestHandler => async (req, res) => {
  res.json((await svc.listManagers(getActor(res), await at.onBehalf(req, res))).map(toManager));
};

export const inviteManagerController: Handler = (svc) => async (req, res) => {
  const b = parseBody(inviteManagerSchema, req);
  res.status(201).json(toManager(await svc.inviteManager(getActor(res), {
    firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, password: b.contrasena, policyVersion: b.versionPolitica,
  })));
};

export const listStaffController: Handler = (svc) => async (_req, res) => {
  res.json((await svc.listStaff(getActor(res))).map(toStaff));
};

/** Multipart: JSON en `datos` y los documentos `cedula` y `antecedentes_penales` (D-31). */
export const createStaffController: Handler = (svc) => async (req, res) => {
  let raw: unknown;
  try {
    raw = JSON.parse(typeof req.body?.datos === 'string' ? req.body.datos : '');
  } catch {
    throw new ValidationError('El campo datos debe ser JSON', undefined, 'invalid_json');
  }
  const b = parseBody(newStaffSchema, { body: raw } as Request);
  const staff = await svc.createStaff(getActor(res), {
    firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, password: b.contrasena, policyVersion: b.versionPolitica,
    zoneId: b.idZona, categoryIds: b.categorias, schedule: b.horarios.map((h) => ({ day: h.dia, start: h.horaInicio, end: h.horaFin })),
  }, staffDocuments(req));
  res.status(201).json(toDetail(staff));
};

export const getStaffController: Handler = (svc) => async (req, res) => {
  res.json(toDetail(await svc.getStaff(getActor(res), resourceId(req))));
};

export const updateStaffController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(staffChangeSchema, req);
  res.json(toDetail(await svc.updateStaff(getActor(res), id, {
    ...(b.nombres !== undefined ? { firstNames: b.nombres } : {}),
    ...(b.apellidos !== undefined ? { lastNames: b.apellidos } : {}),
    ...(b.idZona !== undefined ? { zoneId: b.idZona } : {}),
    ...(b.estadoDisponibilidad !== undefined ? { availability: b.estadoDisponibilidad } : {}),
    ...(b.categorias !== undefined ? { categoryIds: b.categorias } : {}),
    ...(b.horarios !== undefined ? { schedule: b.horarios.map((h) => ({ day: h.dia, start: h.horaInicio, end: h.horaFin })) } : {}),
  })));
};

export const updateOwnAvailabilityController: Handler = (svc) => async (req, res) => {
  const b = parseBody(ownAvailabilitySchema, req);
  res.json(toDetail(await svc.updateOwnAvailability(getActor(res), b.estadoDisponibilidad)));
};

export const staffCredentialsController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(staffCredentialsSchema, req);
  await svc.editStaffCredentials(getActor(res), id, { ...(b.correo ? { email: b.correo } : {}), ...(b.contrasena ? { password: b.contrasena } : {}) });
  res.status(204).end();
};

export const suspendStaffController: Handler = (svc) => async (req, res) => {
  await svc.suspendStaff(getActor(res), resourceId(req));
  res.status(204).end();
};

export const reactivateStaffController: Handler = (svc) => async (req, res) => {
  await svc.reactivateStaff(getActor(res), resourceId(req));
  res.status(204).end();
};

export const removeStaffController: Handler = (svc) => async (req, res) => {
  const { outcome } = await svc.removeStaff(getActor(res), resourceId(req));
  res.json({ resultado: outcome === 'deleted' ? 'eliminado' : 'anonimizado' });
};

export const setStaffPhotoController: Handler = (svc) => async (req, res) => {
  // Primero la propiedad (404) y después el archivo (400): un id ajeno no revela nada (RS-07).
  res.json(toDetail(await svc.setStaffPhoto(getActor(res), resourceId(req), uploadedFile(req, STAFF_PHOTO_FIELD))));
};

export const resubmitStaffDocumentsController: Handler = (svc) => async (req, res) => {
  res.status(201).json(toDetail(await svc.resubmitStaffDocuments(getActor(res), resourceId(req), staffDocuments(req))));
};

