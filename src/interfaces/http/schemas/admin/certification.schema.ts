import { z } from 'zod';
import { dateRange, pagination, searchText, sortDirection } from './list-filters.js';

/** Certificación de empresas y verificación de personal (CP6.1). */
const iso = z.string().describe('Fecha ISO 8601');
const companyStates = z.enum(['pendiente', 'certificada', 'suspendida']);
const verificationStates = z.enum(['pendiente', 'aprobada', 'rechazada']);
const subjects = z.enum(['empresa', 'personal']);
const page = pagination;
const text = z.string().trim().min(3).max(1000);

export const adminCompaniesQuerySchema = z
  .strictObject({
    estado: companyStates.optional(), ...dateRange, q: searchText.optional().describe('Nombre comercial, razón social, RNC o correo'),
    orden: z.enum(['fechaCreacion', 'nombreComercial', 'calificacion']).optional(), direccion: sortDirection.optional(), ...page,
  })
  .meta({ id: 'ConsultaEmpresasAdmin' });
export const verificationsQuerySchema = z
  .strictObject({
    tipo: subjects.optional(), estado: verificationStates.optional(), idEmpresa: z.uuid().optional(), ...dateRange,
    q: searchText.optional().describe('Nombre de la empresa o de la persona'), orden: z.enum(['fechaEnvio']).optional(), direccion: sortDirection.optional(), ...page,
  })
  .meta({ id: 'ConsultaVerificaciones' });

export const observationsSchema = z.strictObject({ observaciones: text }).meta({ id: 'Observaciones' });
export const suspensionReasonSchema = z
  .strictObject({
    motivo: text,
    politicaReservas: z.enum(['mantener', 'cancelar']).optional()
      .describe('Obligatoria si la empresa tiene reservas confirmadas, en camino o en ejecución. `mantener`: la empresa sigue operando solo lo creado antes de la suspensión. `cancelar`: se cancelan las confirmadas con reembolso total; las que están en curso siguen'),
  })
  .meta({ id: 'MotivoSuspension' });
export const noDataSchema = z.strictObject({}).meta({ id: 'SinDatos' });

const companySummary = {
  idEmpresa: z.uuid(), razonSocial: z.string(), nombreComercial: z.string(), rnc: z.string(), estado: companyStates,
  fechaCertificacion: iso.nullable(), fechaCreacion: iso, verificacionPendiente: z.boolean(), calificacionPromedio: z.number(), totalResenas: z.number().int(),
  totalPersonal: z.number().int().min(0),
};
const documentRef = z.object({ idDocumento: z.uuid(), tipo: z.string() });
const verification = z.object({
  idVerificacion: z.uuid(), estado: verificationStates, observaciones: z.string().nullable(), fechaEnvio: iso, fechaDecision: iso.nullable(),
  documentos: z.array(documentRef),
});

export const adminCompaniesPageSchema = z
  .object({ elementos: z.array(z.object(companySummary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaEmpresasAdmin' });

export const adminCompanySchema = z
  .object({
    ...companySummary,
    correoEmpresarial: z.string(), telefono: z.string(), direccionFiscal: z.string(), descripcion: z.string().nullable(),
    tasaComision: z.number().nullable().describe('Porcentaje propio; null = comisión general'),
    zonas: z.array(z.object({ idZona: z.uuid(), zona: z.string(), provincia: z.string() })),
    responsables: z.array(z.object({ idResponsable: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(), estado: z.string() })),
    totalPersonal: z.number().int(),
    verificaciones: z.array(verification),
    // BACKEND-3 G7 (adenda): solo los devuelve GET /admin/empresas/{id}.
    banco: z.string().nullable().optional(),
    numeroCuentaEnmascarado: z.string().nullable().optional().describe('Solo los últimos 4 dígitos (DEC-11); el número completo nunca sale de la API'),
    logoUrl: z.string().nullable().optional().describe('URL firmada y temporal del logo'),
  })
  .meta({ id: 'EmpresaAdmin' });

export const verificationsPageSchema = z
  .object({
    elementos: z.array(z.object({
      tipo: subjects, idVerificacion: z.uuid(), idSujeto: z.uuid(), nombre: z.string(), idEmpresa: z.uuid(), empresa: z.string(),
      estado: verificationStates, fechaEnvio: iso, fechaDecision: iso.nullable(),
      documentos: z.array(z.strictObject({ tipo: z.string() })),
    })),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaVerificaciones' });

export const adminStaffVerificationSchema = z
  .object({
    idVerificacion: z.uuid(), estado: verificationStates, observaciones: z.string().nullable(), fechaEnvio: iso, fechaDecision: iso.nullable(),
    vigente: z.boolean().describe('Es el envío más reciente del personal'),
    personal: z.object({
      idPersonal: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(), estadoVerificacion: z.string(), estadoCuenta: z.string(),
    }),
    empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string(), estado: companyStates }),
    documentos: z.array(documentRef),
    historial: z.array(verification.omit({ documentos: true }).extend({ documentos: z.array(z.string()) })),
  })
  .meta({ id: 'VerificacionPersonalAdmin' });

export const documentUrlSchema = z
  .object({ url: z.string(), expiraEnSegundos: z.number().int() })
  .meta({ id: 'UrlDocumento' });
