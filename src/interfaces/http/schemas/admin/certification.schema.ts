import { z } from 'zod';

/** Certificación de empresas y verificación de personal (CP6.1). */
const iso = z.string().describe('Fecha ISO 8601');
const companyStates = z.enum(['pendiente', 'certificada', 'suspendida']);
const verificationStates = z.enum(['pendiente', 'aprobada', 'rechazada']);
const subjects = z.enum(['empresa', 'personal']);
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};
const text = z.string().trim().min(3).max(1000);

export const esquemaConsultaEmpresasAdmin = z.strictObject({ estado: companyStates.optional(), ...page }).meta({ id: 'ConsultaEmpresasAdmin' });
export const esquemaConsultaVerificaciones = z
  .strictObject({ tipo: subjects.optional(), estado: verificationStates.optional(), ...page })
  .meta({ id: 'ConsultaVerificaciones' });

export const esquemaObservaciones = z.strictObject({ observaciones: text }).meta({ id: 'Observaciones' });
export const esquemaMotivoSuspension = z.strictObject({ motivo: text }).meta({ id: 'MotivoSuspension' });
export const esquemaSinDatos = z.strictObject({}).meta({ id: 'SinDatos' });

const companySummary = {
  idEmpresa: z.uuid(), razonSocial: z.string(), nombreComercial: z.string(), rnc: z.string(), estado: companyStates,
  fechaCertificacion: iso.nullable(), fechaCreacion: iso, verificacionPendiente: z.boolean(), calificacionPromedio: z.number(), totalResenas: z.number().int(),
};
const documentRef = z.object({ idDocumento: z.uuid(), tipo: z.string() });
const verification = z.object({
  idVerificacion: z.uuid(), estado: verificationStates, observaciones: z.string().nullable(), fechaEnvio: iso, fechaDecision: iso.nullable(),
  documentos: z.array(documentRef),
});

export const esquemaPaginaEmpresasAdmin = z
  .object({ elementos: z.array(z.object(companySummary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaEmpresasAdmin' });

export const esquemaEmpresaAdmin = z
  .object({
    ...companySummary,
    correoEmpresarial: z.string(), telefono: z.string(), direccionFiscal: z.string(), descripcion: z.string().nullable(),
    tasaComision: z.number().nullable().describe('Porcentaje propio; null = comisión general'),
    zonas: z.array(z.object({ idZona: z.uuid(), zona: z.string(), provincia: z.string() })),
    responsables: z.array(z.object({ idResponsable: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(), estado: z.string() })),
    totalPersonal: z.number().int(),
    verificaciones: z.array(verification),
  })
  .meta({ id: 'EmpresaAdmin' });

export const esquemaPaginaVerificaciones = z
  .object({
    elementos: z.array(z.object({
      tipo: subjects, idVerificacion: z.uuid(), idSujeto: z.uuid(), nombre: z.string(), idEmpresa: z.uuid(), empresa: z.string(),
      estado: verificationStates, fechaEnvio: iso, fechaDecision: iso.nullable(),
    })),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaVerificaciones' });

export const esquemaVerificacionPersonalAdmin = z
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

export const esquemaUrlDocumento = z
  .object({ url: z.string(), expiraEnSegundos: z.number().int() })
  .meta({ id: 'UrlDocumento' });
