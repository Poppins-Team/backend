import type { RequestHandler } from 'express';
import type { VerificationRecord } from '../../../../application/administration/contract.js';
import type {
  CompanyManagementService, CompanyOperationalStatus, CompanyProfileView, CompanyZone, OfferedAddon, OfferedService,
} from '../../../../application/catalog/contract.js';
import { ValidationError } from '../../../../shared/errors.js';
import { uploadedFile } from '../../middlewares/uploads.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { OWN_COMPANY, type CompanyScope } from './company-scope.js';
import {
  companyProfileChangeSchema, zoneChangeSchema, newZoneSchema, addonPriceSchema, servicePriceSchema, LOGO_FIELD,
} from '../../schemas/company/company.schema.js';
import { DOCUMENT_FIELDS } from '../../schemas/identity/registration.schema.js';
import { parseBody } from '../../validation.js';

/** DEC-11: solo se devuelven los últimos 4 dígitos (`•••• 1234`); el número completo no sale de la base. */
export const maskAccount = (n: string | null): string | null => {
  if (n === null) return null;
  const digits = n.replace(/\D/g, '');
  return digits.length === 0 ? null : `•••• ${digits.slice(-4)}`;
};

export const toProfile = (p: CompanyProfileView) => ({
  idEmpresa: p.companyId, razonSocial: p.legalName, rnc: p.rnc, correoEmpresarial: p.businessEmail, direccionFiscal: p.fiscalAddress,
  nombreComercial: p.tradeName, descripcion: p.description, telefonoContacto: p.phone, logoUrl: p.logoUrl,
  banco: p.bank, numeroCuentaEnmascarado: maskAccount(p.accountNumber), estado: p.status, fechaCertificacion: p.certifiedAt?.toISOString() ?? null,
  tasaComision: p.commissionRate, calificacionPromedio: p.rating, totalResenas: p.totalReviews,
});
const toZone = (z: CompanyZone) => ({ idZona: z.zoneId, zona: z.zone, provincia: z.province, personal: z.staffCount, idSector: z.sectorId ?? null });
const toService = (s: OfferedService) => ({
  idCategoria: s.categoryId, nombre: s.categoryName, descripcion: s.description, precioCentavos: s.priceCents, duracionMinutos: s.durationMinutes, activo: s.active,
  precioReferencialCentavos: s.referencePriceCents, duracionReferencialMinutos: s.referenceDurationMinutes,
});
const toAddon = (a: OfferedAddon) => ({ idServicioAdicional: a.addonId, nombre: a.name, precioCentavos: a.priceCents, activo: a.active });
const toVerification = (v: { status: CompanyOperationalStatus; history: VerificationRecord[] }) => ({
  estado: v.status,
  historial: v.history.map((h) => ({
    idVerificacion: h.verificationId, estado: h.state, observaciones: h.observations, fechaEnvio: h.submittedAt.toISOString(),
    fechaDecision: h.decidedAt?.toISOString() ?? null, documentos: h.documentTypes,
  })),
});

/** BACKEND-3 G4: con `at` el mismo controlador sirve a la ruta del administrador (a nombre de la empresa de `:id`). */
type Handler = (svc: CompanyManagementService, at?: CompanyScope) => RequestHandler;

export const getCompanyProfileController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  res.json(toProfile(await svc.getProfile(getActor(res), onBehalf)));
};

export const updateCompanyProfileController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const b = parseBody(companyProfileChangeSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.json(toProfile(await svc.updateProfile(getActor(res), {
    ...(b.nombreComercial !== undefined ? { tradeName: b.nombreComercial } : {}),
    ...(b.descripcion !== undefined ? { description: b.descripcion } : {}),
    ...(b.telefonoContacto !== undefined ? { phone: b.telefonoContacto } : {}),
    ...(b.banco !== undefined ? { bank: b.banco } : {}),
    ...(b.numeroCuenta !== undefined ? { accountNumber: b.numeroCuenta } : {}),
  }, onBehalf)));
};

export const setCompanyLogoController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  const content = uploadedFile(req, LOGO_FIELD);
  if (!content) throw new ValidationError('Adjunte la imagen en el campo logo', undefined, 'logo_required');
  res.json(toProfile(await svc.setLogo(getActor(res), content, onBehalf)));
};

export const listZonesController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  res.json((await svc.listZones(getActor(res), onBehalf)).map(toZone));
};

export const addZoneController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const b = parseBody(newZoneSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.status(201).json(toZone(await svc.addZone(getActor(res), {
    ...(b.zona !== undefined ? { zone: b.zona } : {}), ...(b.provincia !== undefined ? { province: b.provincia } : {}), ...(b.idSector !== undefined ? { sectorId: b.idSector } : {}),
  }, onBehalf)));
};

export const updateZoneController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const id = resourceId(req, at.param);
  const b = parseBody(zoneChangeSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.json(toZone(await svc.updateZone(getActor(res), id, {
    ...(b.zona !== undefined ? { zone: b.zona } : {}), ...(b.provincia !== undefined ? { province: b.provincia } : {}),
    ...(b.idSector !== undefined ? { sectorId: b.idSector } : {}),
  }, onBehalf)));
};

export const deleteZoneController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  await svc.deleteZone(getActor(res), resourceId(req, at.param), onBehalf);
  res.status(204).end();
};

export const listServicesController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  res.json((await svc.listServices(getActor(res), onBehalf)).map(toService));
};

export const putServiceController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const id = resourceId(req, at.param);
  const b = parseBody(servicePriceSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.json(toService(await svc.putService(getActor(res), id, {
    ...(b.precioCentavos !== undefined ? { priceCents: b.precioCentavos } : {}),
    ...(b.duracionMinutos !== undefined ? { durationMinutes: b.duracionMinutos } : {}),
    ...(b.descripcion !== undefined ? { description: b.descripcion } : {}),
    ...(b.activo !== undefined ? { active: b.activo } : {}),
  }, onBehalf)));
};

export const deleteServiceController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  await svc.deleteService(getActor(res), resourceId(req, at.param), onBehalf);
  res.status(204).end();
};

export const listAddonsController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  res.json((await svc.listAddons(getActor(res), onBehalf)).map(toAddon));
};

export const putAddonController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const id = resourceId(req, at.param);
  const b = parseBody(addonPriceSchema, req);
  const onBehalf = await at.onBehalf(req, res);
  res.json(toAddon(await svc.putAddon(getActor(res), id, {
    ...(b.precioCentavos !== undefined ? { priceCents: b.precioCentavos } : {}),
    ...(b.activo !== undefined ? { active: b.activo } : {}),
  }, onBehalf)));
};

export const deleteAddonController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  await svc.deleteAddon(getActor(res), resourceId(req, at.param), onBehalf);
  res.status(204).end();
};

export const getVerificationController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  res.json(toVerification(await svc.verification(getActor(res), onBehalf)));
};

export const resubmitDocumentsController: Handler = (svc, at = OWN_COMPANY) => async (req, res) => {
  const onBehalf = await at.onBehalf(req, res);
  const documents = DOCUMENT_FIELDS.flatMap((type) => {
    const content = uploadedFile(req, type);
    return content ? [{ type, content }] : [];
  });
  res.status(201).json(toVerification(await svc.resubmitDocuments(getActor(res), documents, onBehalf)));
};
