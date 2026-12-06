import { z } from 'zod';

/** Esquemas de la empresa (CP4.1). Los cuerpos son estrictos: la razón social y el RNC no se editan aquí. */
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido');
const iso = z.string().describe('Fecha ISO 8601');
const status = z.enum(['pendiente', 'certificada', 'suspendida']);

export const companyProfileChangeSchema = z
  .strictObject({
    nombreComercial: z.string().trim().min(2).max(200).optional(),
    descripcion: z.string().trim().max(2000).nullable().optional(),
    telefonoContacto: phone.optional(),
    banco: z.string().trim().min(2).max(100).nullable().optional(),
    numeroCuenta: z.string().trim().regex(/^[0-9-]{4,34}$/, 'Número de cuenta inválido').nullable().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un campo' })
  .meta({ id: 'CambioPerfilEmpresa' });

export const companyProfileSchema = z
  .object({
    idEmpresa: z.uuid(), razonSocial: z.string(), rnc: z.string(), correoEmpresarial: z.string(), direccionFiscal: z.string(),
    nombreComercial: z.string(), descripcion: z.string().nullable(), telefonoContacto: z.string(),
    logoUrl: z.string().nullable().describe('URL firmada de 5 minutos (RS-16)'),
    banco: z.string().nullable(), numeroCuentaEnmascarado: z.string().nullable().describe('`•••• 1234`: solo los últimos 4 dígitos (DEC-11)'), estado: status, fechaCertificacion: iso.nullable(),
    tasaComision: z.number().nullable(), calificacionPromedio: z.number(), totalResenas: z.number().int(),
  })
  .meta({ id: 'PerfilEmpresa' });

export const newZoneSchema = z
  .strictObject({ zona: z.string().trim().min(2).max(100), provincia: z.string().trim().min(2).max(100) })
  .meta({ id: 'NuevaZona' });

export const zoneChangeSchema = z
  .strictObject({ zona: z.string().trim().min(2).max(100).optional(), provincia: z.string().trim().min(2).max(100).optional() })
  .refine((b) => b.zona !== undefined || b.provincia !== undefined, { message: 'Indique la zona o la provincia' })
  .meta({ id: 'CambioZona' });

export const zoneSchema = z
  .object({ idZona: z.uuid(), zona: z.string(), provincia: z.string(), personal: z.number().int().describe('Personal en la zona: si hay, no se borra') })
  .meta({ id: 'ZonaEmpresa' });

export const servicePriceSchema = z
  .strictObject({
    precioCentavos: z.number().int().min(0).max(100_000_000).optional().describe('Obligatorio al ofrecer la categoría por primera vez'),
    duracionMinutos: z.number().int().min(15).max(1440).optional().describe('Obligatorio al ofrecer la categoría por primera vez'),
    descripcion: z.string().trim().max(500).nullable().optional().describe('Lo que incluye el servicio; los hogares lo ven en la ficha de la empresa'),
    activo: z.boolean().optional().describe('false pausa la oferta: deja de salir en la comparación y no se puede reservar'),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un campo' })
  .meta({ id: 'PrecioServicio' });

export const companyServiceSchema = z
  .object({
    idCategoria: z.uuid(), nombre: z.string(), precioCentavos: z.number().int(), duracionMinutos: z.number().int(),
    descripcion: z.string().nullable().optional(), activo: z.boolean().optional(),
  })
  .meta({ id: 'ServicioEmpresa' });

export const addonPriceSchema = z
  .strictObject({
    precioCentavos: z.number().int().min(0).max(100_000_000).optional().describe('Obligatorio al ofrecer el adicional por primera vez'),
    activo: z.boolean().optional().describe('false pausa el adicional: no se puede reservar'),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un campo' })
  .meta({ id: 'PrecioAdicional' });

export const companyAddonSchema = z
  .object({ idServicioAdicional: z.uuid(), nombre: z.string(), precioCentavos: z.number().int(), activo: z.boolean().optional() })
  .meta({ id: 'AdicionalEmpresa' });

export const companyVerificationSchema = z
  .object({
    estado: status,
    historial: z.array(z.object({
      idVerificacion: z.uuid(), estado: z.enum(['pendiente', 'aprobada', 'rechazada']), observaciones: z.string().nullable(),
      fechaEnvio: iso, fechaDecision: iso.nullable(), documentos: z.array(z.string()).describe('Solo los tipos: las rutas no se exponen'),
    })),
  })
  .meta({ id: 'VerificacionEmpresa' });

/** Campo de archivo del logo (multipart). */
export const LOGO_FIELD = 'logo';
