import { z } from 'zod';

/** `GET /yo`: el perfil y su estado según el rol. Nunca datos cifrados ni ids de Auth. */
export const ownProfileSchema = z
  .object({
    rol: z.enum(['hogar', 'responsable', 'personal', 'administrador']),
    idPerfil: z.uuid(),
    nombres: z.string(),
    apellidos: z.string(),
    correo: z.string(),
    telefono: z.string().nullable(),
    fechaCreacion: z.iso.datetime({ offset: true }).describe('Fecha de alta de la cuenta ("Miembro desde")'),
    estadoCuenta: z.enum(['activa', 'suspendida', 'invitado', 'activo', 'suspendido']).describe('hogar, personal y administrador: activa o suspendida; responsable: invitado, activo o suspendido'),
    empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string(), estado: z.enum(['pendiente', 'certificada', 'suspendida']) }).optional(),
    estadoVerificacion: z.enum(['pendiente', 'aprobada', 'rechazada']).optional(),
    estadoDisponibilidad: z.enum(['disponible', 'no_disponible', 'vacaciones']).optional().describe('Solo personal'),
    observacionesVerificacion: z.string().optional().describe('Solo personal rechazado: el motivo que dejó el administrador'),
    versionPoliticaVigente: z.string().optional().describe('Versión vigente de la política de privacidad (no para administradores)'),
    versionPoliticaAceptada: z.string().optional().describe('La última versión que aceptó esta cuenta; si es anterior a la vigente, las escrituras dan 409 consent_required'),
    nivel: z.enum(['superadmin', 'operaciones', 'soporte', 'finanzas']).optional(),
    capacidades: z.array(z.string()).optional().describe('Solo administradores: lo que su nivel puede hacer (por ejemplo view_companies, manage_bookings)'),
  })
  .meta({ id: 'PerfilPropio' });

const name = z.string().trim().min(1).max(100);
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido').nullable();
const atLeastOne = (b: Record<string, unknown>) => Object.keys(b).length > 0;

/**
 * `PATCH /yo`: lista blanca por rol. Correo y contraseña van por `/yo/credenciales`; rol, estado, nivel, empresa y
 * cualquier otro campo dan 400 (RS-08).
 */
export const profileChangeSchemaWithPhone = z
  .strictObject({ nombres: name.optional(), apellidos: name.optional(), telefono: phone.optional() })
  .refine(atLeastOne, { message: 'No hay cambios' })
  .meta({ id: 'CambioPerfil' });

export const adminProfileChangeSchema = z
  .strictObject({ nombres: name.optional(), apellidos: name.optional() })
  .refine(atLeastOne, { message: 'No hay cambios' })
  .meta({ id: 'CambioPerfilAdministrador' });

export const consentSchema = z
  .strictObject({ versionPolitica: z.string().trim().min(1).max(50) })
  .meta({ id: 'Consentimiento' });

export const erasureRequestSchema = z
  .strictObject({ motivo: z.string().trim().max(1000).optional() })
  .meta({ id: 'SolicitudSupresion' });

export const createdTicketSchema = z.object({ codigoTicket: z.string() }).meta({ id: 'TicketCreado' });
