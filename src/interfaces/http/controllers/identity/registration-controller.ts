import type { Request, RequestHandler } from 'express';
import type { RegistrationService, RequestMeta, UploadedDocument } from '../../../../application/identity/contract.js';
import { ValidationError } from '../../../../shared/errors.js';
import { uploadedFile } from '../../middlewares/uploads.js';
import { getAuthentication } from '../../request-context.js';
import { DOCUMENT_FIELDS, completeHouseholdSchema, companyRegistrationSchema, householdRegistrationSchema } from '../../schemas/identity/registration.schema.js';
import { parseBody } from '../../validation.js';

export function requestMeta(req: Request): RequestMeta {
  return { ip: req.ip ?? null };
}

/** `POST /registro/hogar`. */
export function registerHouseholdController(registration: RegistrationService): RequestHandler {
  return async (req, res) => {
    const b = parseBody(householdRegistrationSchema, req);
    const { profileId } = await registration.registerHousehold({
      firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, password: b.contrasena,
      ...(b.telefono ? { phone: b.telefono } : {}), policyVersion: b.versionPolitica,
    }, requestMeta(req));
    res.status(201).json({ idPerfil: profileId });
  };
}

/** `POST /registro/hogar/completar` (D-33): la credencial de Google sin rol completa su perfil de hogar. */
export function completeHouseholdController(registration: RegistrationService): RequestHandler {
  return async (req, res) => {
    const auth = getAuthentication(res);
    if (auth.kind !== 'unregistered') throw new ValidationError('El registro de esta cuenta ya está completo', undefined, 'registration_already_complete');
    const b = parseBody(completeHouseholdSchema, req);
    const { profileId } = await registration.completeGoogleHousehold(auth.authId, {
      firstNames: b.nombres, lastNames: b.apellidos, ...(b.telefono ? { phone: b.telefono } : {}), policyVersion: b.versionPolitica,
    }, requestMeta(req));
    res.status(201).json({ idPerfil: profileId });
  };
}

/** `POST /registro/empresa` (multipart: campo `datos` en JSON y un archivo por tipo de documento). */
export function registerCompanyController(registration: RegistrationService): RequestHandler {
  return async (req, res) => {
    let raw: unknown;
    try {
      raw = JSON.parse(typeof req.body?.datos === 'string' ? req.body.datos : '');
    } catch {
      throw new ValidationError('El campo datos debe ser JSON', undefined, 'invalid_json');
    }
    const b = parseBody(companyRegistrationSchema, { body: raw } as Request);
    const documents: UploadedDocument[] = [];
    for (const type of DOCUMENT_FIELDS) {
      const content = uploadedFile(req, type);
      if (content) documents.push({ type, content });
    }
    const { companyId, managerId } = await registration.registerCompany({
      company: {
        legalName: b.empresa.razonSocial, tradeName: b.empresa.nombreComercial, rnc: b.empresa.rnc,
        businessEmail: b.empresa.correoEmpresarial, phone: b.empresa.telefono, fiscalAddress: b.empresa.direccionFiscal,
        ...(b.empresa.descripcion ? { description: b.empresa.descripcion } : {}),
      },
      zones: b.zonas.map((z) => ({
        ...(z.zona !== undefined ? { zone: z.zona } : {}), ...(z.provincia !== undefined ? { province: z.provincia } : {}), ...(z.idSector !== undefined ? { sectorId: z.idSector } : {}),
      })),
      manager: {
        firstNames: b.responsable.nombres, lastNames: b.responsable.apellidos, email: b.responsable.correo,
        password: b.responsable.contrasena, ...(b.responsable.telefono ? { phone: b.responsable.telefono } : {}),
        policyVersion: b.versionPolitica,
      },
    }, documents, requestMeta(req));
    res.status(201).json({ idEmpresa: companyId, idResponsable: managerId });
  };
}
