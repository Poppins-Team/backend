import { z } from 'zod';
import { companyProfileChangeShape, companyProfileSchema } from '../company/company.schema.js';
import { inviteManagerSchema, managerSchema } from '../company/team.schema.js';
import { adminReasonSchema } from './admin-reason.schema.js';

/** BACKEND-3 G4: empresas y responsables desde /admin. Cuerpos estrictos (RS-08); el motivo lo quita el middleware. */
const name = z.string().trim().min(1, 'Obligatorio').max(100, 'Máximo 100 caracteres');
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido');
const email = z.email('Correo inválido').max(254);
const rnc = z.string().regex(/^(\d{9}|\d{11})$/, 'El RNC tiene 9 u 11 dígitos');
const policyVersion = z.string().trim().min(1, 'Obligatoria').max(50)
  .describe('Versión de la política de privacidad que la persona aceptó al pedir el alta (queda con canal alta_por_administrador)');
const someChange = (b: Record<string, unknown>) => Object.keys(b).length > 0;
const correoEnviado = z.boolean().describe('Si Auth envió el correo para fijar la contraseña; si no, la persona lo pide con "olvidé mi contraseña"');

const newCompanyShape = {
  razonSocial: z.string().trim().min(1).max(200),
  nombreComercial: z.string().trim().min(1).max(200),
  rnc,
  correoEmpresarial: email,
  telefonoContacto: phone,
  direccionFiscal: z.string().trim().min(1).max(300),
  descripcion: z.string().trim().max(2000).optional(),
  idSectores: z.array(z.uuid()).min(1, 'Indique al menos un sector').max(50)
    .describe('Zonas de cobertura: sectores del catálogo (GET /catalogo/sectores); uno inexistente o inactivo es 404'),
  responsable: z.strictObject({ nombres: name, apellidos: name, correo: email, telefono: phone.optional(), versionPolitica: policyVersion })
    .describe('Responsable principal: su cuenta nace sin contraseña y recibe el correo para fijarla (D-1)'),
};

/** Todo el perfil: lo que edita la empresa más los datos del registro (G4.3). */
const companyChangeShape = {
  razonSocial: z.string().trim().min(1).max(200).optional().describe('Queda resaltado en la bitácora (fila propia)'),
  rnc: rnc.optional().describe('Queda resaltado en la bitácora (fila propia); uno de otra empresa es 409 duplicate_company'),
  correoEmpresarial: email.optional().describe('Uno de otra empresa es 409 duplicate_company'),
  direccionFiscal: z.string().trim().min(1).max(300).optional(),
  ...companyProfileChangeShape,
};

const managerChangeShape = {
  nombres: name.optional(), apellidos: name.optional(), telefono: phone.nullable().optional().describe('null lo borra'),
};

/** Lo que valida el controlador. */
export const newCompanySchema = z.strictObject(newCompanyShape);
export const companyChangeSchema = z.strictObject(companyChangeShape).refine(someChange, { message: 'Indique al menos un campo' });
export const inviteManagerAdminSchema = inviteManagerSchema.omit({ contrasena: true });
export const managerChangeSchema = z.strictObject(managerChangeShape).refine(someChange, { message: 'No hay cambios' });

/** Lo que documenta OpenAPI: el mismo cuerpo con `motivo`. */
export const newCompanyBodySchema = z.strictObject({ ...newCompanyShape, motivo: adminReasonSchema }).meta({ id: 'NuevaEmpresaAdmin' });
export const companyChangeBodySchema = z.strictObject({ ...companyChangeShape, motivo: adminReasonSchema })
  .refine(someChange, { message: 'Indique al menos un campo' }).meta({ id: 'CambioEmpresaAdmin' });
export const inviteManagerAdminBodySchema = inviteManagerAdminSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'InvitarResponsableAdmin' });
export const managerChangeBodySchema = z.strictObject({ ...managerChangeShape, motivo: adminReasonSchema })
  .refine(someChange, { message: 'No hay cambios' }).meta({ id: 'CambioResponsableAdmin' });

export const createdCompanySchema = z
  .object({ empresa: companyProfileSchema, idResponsable: z.uuid(), correoEnviado })
  .meta({ id: 'EmpresaCreada' });

export const invitedManagerSchema = managerSchema.safeExtend({ correoEnviado: correoEnviado.optional() }).meta({ id: 'ResponsableInvitado' });

/** Archivo del logo (multipart) con el motivo del administrador como campo de texto. */
export const ADMIN_MULTIPART_TEXT_FIELDS = ['motivo'] as const;
