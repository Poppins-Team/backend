import type { RequestHandler } from 'express';
import type {
  AdminCompanyDetail, AdminCompanySummary, AdminStaffVerificationDetail, CertificationService, VerificationRecord,
} from '../../../../application/administration/contract.js';
import { NotFound } from '../../../../shared/errors.js';
import { maskAccount } from '../company/company-controller.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  adminCompaniesQuerySchema, verificationsQuerySchema, suspensionReasonSchema, observationsSchema, noDataSchema,
} from '../../schemas/admin/certification.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;
const paging = (q: { pagina?: number | undefined; limite?: number | undefined }) => ({
  ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
});

const toSummary = (c: AdminCompanySummary) => ({
  idEmpresa: c.companyId, razonSocial: c.legalName, nombreComercial: c.tradeName, rnc: c.rnc, estado: c.state,
  fechaCertificacion: iso(c.certifiedAt), fechaCreacion: c.createdAt.toISOString(), verificacionPendiente: c.pendingVerification,
  calificacionPromedio: c.rating, totalResenas: c.reviewCount, totalPersonal: c.staffCount,
  tasaComision: c.commissionRate,
});

const toRecord = (v: VerificationRecord) => ({
  idVerificacion: v.verificationId, estado: v.state, observaciones: v.observations, fechaEnvio: v.submittedAt.toISOString(), fechaDecision: iso(v.decidedAt),
});

const toDocs = (docs: { documentId: string; type: string }[]) => docs.map((d) => ({ idDocumento: d.documentId, tipo: d.type }));

const toDetail = (c: AdminCompanyDetail) => ({
  ...toSummary(c),
  correoEmpresarial: c.businessEmail, telefono: c.phone, direccionFiscal: c.fiscalAddress, descripcion: c.description,
  zonas: c.zones.map((z) => ({ idZona: z.zoneId, zona: z.zone, provincia: z.province })),
  responsables: c.managers.map((m) => ({ idResponsable: m.managerId, nombres: m.firstNames, apellidos: m.lastNames, correo: m.email, estado: m.accountStatus })),
  totalPersonal: c.staffCount,
  verificaciones: c.verifications.map((v) => ({ ...toRecord(v), documentos: toDocs(v.documents) })),
  // BACKEND-3 G7 (adenda): solo en el detalle; el número de cuenta sale enmascarado (DEC-11).
  ...(c.bank !== undefined ? { banco: c.bank } : {}),
  ...(c.accountNumber !== undefined ? { numeroCuentaEnmascarado: maskAccount(c.accountNumber) } : {}),
  ...(c.logoUrl !== undefined ? { logoUrl: c.logoUrl } : {}),
});

const toStaffVerification = (v: AdminStaffVerificationDetail) => ({
  idVerificacion: v.verificationId, estado: v.state, observaciones: v.observations, fechaEnvio: v.submittedAt.toISOString(),
  fechaDecision: iso(v.decidedAt), vigente: v.latest,
  personal: {
    idPersonal: v.staff.staffId, nombres: v.staff.firstNames, apellidos: v.staff.lastNames, correo: v.staff.email,
    estadoVerificacion: v.staff.verificationStatus, estadoCuenta: v.staff.accountStatus,
  },
  empresa: { idEmpresa: v.company.companyId, nombreComercial: v.company.tradeName, estado: v.company.state },
  documentos: toDocs(v.documents),
  historial: v.history.map((h) => ({ ...toRecord(h), documentos: h.documentTypes })),
});

type Handler = (svc: CertificationService) => RequestHandler;

export const listCompaniesAdminController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(adminCompaniesQuerySchema, req);
  const p = await svc.listCompanies(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...(q.q ? { q: q.q } : {}),
    ...(q.orden ? { sort: ({ fechaCreacion: 'createdAt', nombreComercial: 'tradeName', calificacion: 'rating' } as const)[q.orden] } : {}),
    ...(q.direccion ? { direction: q.direccion } : {}), ...paging(q),
  });
  res.json({ elementos: p.items.map(toSummary), pagina: p.page, limite: p.limit, total: p.total });
};

export const getCompanyAdminController: Handler = (svc) => async (req, res) => {
  res.json(toDetail(await svc.getCompany(getActor(res), resourceId(req))));
};

export const certifyCompanyController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(noDataSchema, req);
  res.json(toDetail(await svc.certify(getActor(res), id)));
};

export const rejectCompanyController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(observationsSchema, req);
  res.json(toDetail(await svc.reject(getActor(res), id, b.observaciones)));
};

export const suspendCompanyController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(suspensionReasonSchema, req);
  res.json(toDetail(await svc.suspend(getActor(res), id, b.motivo, b.politicaReservas)));
};

export const reactivateCompanyController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(noDataSchema, req);
  res.json(toDetail(await svc.reactivate(getActor(res), id)));
};

export const listVerificationsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(verificationsQuerySchema, req);
  const p = await svc.listVerifications(getActor(res), {
    ...(q.tipo ? { subject: q.tipo } : {}), ...(q.estado ? { state: q.estado } : {}), ...(q.idEmpresa ? { companyId: q.idEmpresa } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...(q.q ? { q: q.q } : {}),
    ...(q.orden ? { sort: 'submittedAt' as const } : {}), ...(q.direccion ? { direction: q.direccion } : {}), ...paging(q),
  });
  res.json({
    elementos: p.items.map((v) => ({
      tipo: v.subject, idVerificacion: v.verificationId, idSujeto: v.subjectId, nombre: v.subjectName, idEmpresa: v.companyId, empresa: v.companyName,
      estado: v.state, fechaEnvio: v.submittedAt.toISOString(), fechaDecision: iso(v.decidedAt),
      documentos: v.documentTypes.map((tipo) => ({ tipo })),
    })),
    pagina: p.page, limite: p.limit, total: p.total,
  });
};

export const getStaffVerificationController: Handler = (svc) => async (req, res) => {
  res.json(toStaffVerification(await svc.getStaffVerification(getActor(res), resourceId(req))));
};

export const approveStaffController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(noDataSchema, req);
  res.json(toStaffVerification(await svc.approveStaff(getActor(res), id)));
};

export const rejectStaffController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(observationsSchema, req);
  res.json(toStaffVerification(await svc.rejectStaff(getActor(res), id, b.observaciones)));
};

/** `:tipo` es `empresa` o `personal`; cualquier otro valor es un documento que no existe (404, RS-07). */
export const documentUrlController: Handler = (svc) => async (req, res) => {
  const subject = req.params.tipo;
  if (subject !== 'empresa' && subject !== 'personal') throw new NotFound('Documento no encontrado', 'document_not_found');
  const r = await svc.documentUrl(getActor(res), subject, resourceId(req));
  res.set('Cache-Control', 'no-store').json({ url: r.url, expiraEnSegundos: r.expiresInSeconds });
};
