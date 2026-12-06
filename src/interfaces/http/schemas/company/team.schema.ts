import { z } from 'zod';

/** Esquemas del equipo de la empresa (CP4.2). Estrictos (RS-08): un `rol` o un `estado` en el cuerpo es 400. */
const name = z.string().trim().min(1, 'Obligatorio').max(100, 'Máximo 100 caracteres');
const email = z.email('Correo inválido').max(254);
const password = z.string().min(8, 'Mínimo 8 caracteres').max(72, 'Máximo 72 caracteres');
const policyVersion = z.string().trim().min(1, 'Obligatoria').max(50);
const iso = z.string().describe('Fecha ISO 8601');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora en formato HH:MM');
const availability = z.enum(['disponible', 'no_disponible', 'vacaciones']);
const slot = z.strictObject({ dia: z.number().int().min(1).max(7).describe('1 = lunes … 7 = domingo'), horaInicio: hhmm, horaFin: hhmm });
const categories = z.array(z.uuid()).min(1, 'Al menos una categoría').max(20).refine((a) => new Set(a).size === a.length, { message: 'Categoría repetida' });
const schedule = z.array(slot).max(21);

export const inviteManagerSchema = z
  .strictObject({ nombres: name, apellidos: name, correo: email, contrasena: password, versionPolitica: policyVersion })
  .meta({ id: 'InvitarResponsable' });

export const managerSchema = z
  .object({
    idResponsable: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(), telefono: z.string().nullable(),
    estado: z.enum(['invitado', 'activo', 'suspendido']), fechaInvitacion: iso, fechaActivacion: iso.nullable(),
  })
  .meta({ id: 'Responsable' });

/** Campo `datos` (JSON) del alta de personal; los documentos van como archivos `cedula` y `antecedentes_penales` (D-31). */
export const newStaffSchema = z
  .strictObject({
    nombres: name, apellidos: name, correo: email, contrasena: password, versionPolitica: policyVersion,
    idZona: z.uuid(), categorias: categories, horarios: schedule.default([]),
  })
  .meta({ id: 'NuevoPersonal' });

export const staffChangeSchema = z
  .strictObject({
    nombres: name.optional(), apellidos: name.optional(), idZona: z.uuid().optional(), estadoDisponibilidad: availability.optional(),
    categorias: categories.optional(), horarios: schedule.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un campo' })
  .meta({ id: 'CambioPersonal' });

/** CO-2: el personal cambia su propia disponibilidad. */
export const ownAvailabilitySchema = z
  .strictObject({ estadoDisponibilidad: availability })
  .meta({ id: 'CambioDisponibilidad' });

export const staffCredentialsSchema = z
  .strictObject({ correo: email.optional(), contrasena: password.optional() })
  .refine((b) => b.correo !== undefined || b.contrasena !== undefined, { message: 'Indique el correo o la contraseña nuevos' })
  .meta({ id: 'CredencialesPersonal' });

const staffSummary = {
  idPersonal: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(),
  fotoUrl: z.string().nullable().describe('URL firmada de 5 minutos'),
  zona: z.object({ idZona: z.uuid(), nombre: z.string() }),
  estadoCuenta: z.enum(['activa', 'suspendida']), estadoVerificacion: z.enum(['pendiente', 'aprobada', 'rechazada']),
  estadoDisponibilidad: availability, asignable: z.boolean().describe('Verificado, activo y disponible'), fechaCreacion: iso,
};

export const staffSchema = z.object(staffSummary).meta({ id: 'Personal' });

export const staffDetailSchema = z
  .object({
    ...staffSummary,
    categorias: z.array(z.uuid()),
    horarios: z.array(z.object({ dia: z.number().int(), horaInicio: z.string(), horaFin: z.string() })),
    verificaciones: z.array(z.object({
      idVerificacion: z.uuid(), estado: z.enum(['pendiente', 'aprobada', 'rechazada']), observaciones: z.string().nullable(),
      fechaEnvio: iso, fechaDecision: iso.nullable(), documentos: z.array(z.string()),
    })),
  })
  .meta({ id: 'DetallePersonal' });

export const deletionResultSchema = z
  .object({ resultado: z.enum(['eliminado', 'anonimizado']).describe('D-22: con historial se anonimiza') })
  .meta({ id: 'ResultadoEliminacion' });

/** Campos de archivo de los documentos del personal (D-31). */
/** B5.2: campo multipart de la foto del personal. */
export const STAFF_PHOTO_FIELD = 'foto';
export const STAFF_DOCUMENT_FIELDS = ['cedula', 'antecedentes_penales'] as const;
