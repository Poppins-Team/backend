import { z } from 'zod';

/** `GET /yo`: el perfil y su estado según el rol. Nunca datos cifrados ni ids de Auth. */
export const esquemaPerfilPropio = z
  .object({
    rol: z.enum(['hogar', 'responsable', 'personal', 'administrador']),
    idPerfil: z.uuid(),
    nombres: z.string(),
    apellidos: z.string(),
    correo: z.string(),
    telefono: z.string().nullable(),
    estadoCuenta: z.enum(['active', 'suspended', 'invited']),
    empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string(), estado: z.enum(['pending', 'certified', 'suspended']) }).optional(),
    estadoVerificacion: z.enum(['pending', 'verified', 'rejected']).optional(),
    nivel: z.enum(['superadmin', 'operaciones', 'soporte', 'finanzas']).optional(),
  })
  .meta({ id: 'PerfilPropio' });

const name = z.string().trim().min(1).max(100);
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido').nullable();
const atLeastOne = (b: Record<string, unknown>) => Object.keys(b).length > 0;

/**
 * `PATCH /yo`: lista blanca por rol. Correo y contraseña van por `/yo/credenciales`; rol, estado, nivel, empresa y
 * cualquier otro campo dan 400 (RS-08).
 */
export const esquemaCambioPerfilConTelefono = z
  .strictObject({ nombres: name.optional(), apellidos: name.optional(), telefono: phone.optional() })
  .refine(atLeastOne, { message: 'No hay cambios' })
  .meta({ id: 'CambioPerfil' });

export const esquemaCambioPerfilAdministrador = z
  .strictObject({ nombres: name.optional(), apellidos: name.optional() })
  .refine(atLeastOne, { message: 'No hay cambios' })
  .meta({ id: 'CambioPerfilAdministrador' });

export const esquemaConsentimiento = z
  .strictObject({ versionPolitica: z.string().trim().min(1).max(50) })
  .meta({ id: 'Consentimiento' });

export const esquemaSolicitudSupresion = z
  .strictObject({ motivo: z.string().trim().max(1000).optional() })
  .meta({ id: 'SolicitudSupresion' });

export const esquemaTicketCreado = z.object({ codigoTicket: z.string() }).meta({ id: 'TicketCreado' });
