import { z } from 'zod';

/**
 * Esquemas del registro (CP2.4). Todos estrictos (RS-08): un campo no previsto —por ejemplo `rol` o `estado`— da 400.
 * La versión de la política es obligatoria: sin consentimiento no hay cuenta (RN-14).
 */
const name = z.string().trim().min(1, 'Obligatorio').max(100, 'Máximo 100 caracteres');
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido');
const email = z.email('Correo inválido').max(254);
const password = z.string().min(8, 'Mínimo 8 caracteres').max(72, 'Máximo 72 caracteres');
const policyVersion = z.string().trim().min(1, 'Obligatoria').max(50);

export const householdRegistrationSchema = z
  .strictObject({ nombres: name, apellidos: name, correo: email, contrasena: password, telefono: phone.optional(), versionPolitica: policyVersion })
  .meta({ id: 'RegistroHogar' });

export const completeHouseholdSchema = z
  .strictObject({ nombres: name, apellidos: name, telefono: phone.optional(), versionPolitica: policyVersion })
  .meta({ id: 'CompletarRegistroHogar' });

/** Campo `datos` (JSON) del multipart de `POST /registro/empresa`; los documentos van en los campos de archivo. */
export const companyRegistrationSchema = z
  .strictObject({
    empresa: z.strictObject({
      razonSocial: z.string().trim().min(1).max(200),
      nombreComercial: z.string().trim().min(1).max(200),
      rnc: z.string().regex(/^(\d{9}|\d{11})$/, 'El RNC tiene 9 u 11 dígitos'),
      correoEmpresarial: email,
      telefono: phone,
      direccionFiscal: z.string().trim().min(1).max(300),
      descripcion: z.string().trim().max(2000).optional(),
    }),
    zonas: z.array(z.strictObject({
      zona: z.string().trim().min(1).max(100).optional().describe('Obligatoria si no llega idSector (D-4)'),
      provincia: z.string().trim().min(1).max(100).optional().describe('Obligatoria si no llega idSector'),
      idSector: z.uuid().optional().describe('BACKEND-3: sector del catálogo (GET /catalogo/sectores); con él, zona y provincia salen del catálogo'),
    }).refine((x) => x.idSector !== undefined || (x.zona !== undefined && x.provincia !== undefined), { message: 'Indique la zona y la provincia, o idSector', path: ['zona'] }))
      .min(1, 'Indique al menos una zona').max(50),
    responsable: z.strictObject({ nombres: name, apellidos: name, correo: email, telefono: phone.optional(), contrasena: password }),
    versionPolitica: policyVersion,
  })
  .meta({ id: 'RegistroEmpresa' });

export const createdProfileSchema = z.object({ idPerfil: z.uuid() }).meta({ id: 'PerfilCreado' });
export const registeredCompanySchema = z.object({ idEmpresa: z.uuid(), idResponsable: z.uuid() }).meta({ id: 'EmpresaRegistrada' });

export const DOCUMENT_FIELDS = ['rnc', 'poliza', 'representante_legal'] as const;
