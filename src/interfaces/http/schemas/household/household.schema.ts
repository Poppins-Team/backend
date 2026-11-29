import { z } from 'zod';

/** Datos del hogar (CP3.2). Cuerpos estrictos: un campo no previsto → 400 (RS-08). */
const text = (max: number) => z.string().trim().min(1, 'Obligatorio').max(max);
const atLeastOne = (b: Record<string, unknown>) => Object.keys(b).length > 0;

export const newAddressSchema = z
  .strictObject({ alias: z.string().trim().max(60).nullable().optional(), calle: text(200), sector: text(100), ciudad: text(100), principal: z.boolean().optional() })
  .meta({ id: 'NuevaDireccion' });

/** Para dejar de ser principal se marca otra: `principal` solo admite `true`. */
export const addressChangeSchema = z
  .strictObject({ alias: z.string().trim().max(60).nullable().optional(), calle: text(200).optional(), sector: text(100).optional(), ciudad: text(100).optional(), principal: z.literal(true).optional() })
  .refine(atLeastOne, { message: 'No hay cambios' })
  .meta({ id: 'CambioDireccion' });

export const addressSchema = z
  .object({ idDireccion: z.uuid(), alias: z.string().nullable(), calle: z.string(), sector: z.string(), ciudad: z.string(), principal: z.boolean() })
  .meta({ id: 'Direccion' });

const phoneNumber = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido');
const phoneType = z.enum(['movil', 'casa', 'trabajo']);

export const newPhoneSchema = z
  .strictObject({ numero: phoneNumber, tipo: phoneType, principal: z.boolean().optional() })
  .meta({ id: 'NuevoTelefono' });

export const phoneChangeSchema = z
  .strictObject({ numero: phoneNumber.optional(), tipo: phoneType.optional(), principal: z.literal(true).optional() })
  .refine(atLeastOne, { message: 'No hay cambios' })
  .meta({ id: 'CambioTelefono' });

export const phoneSchema = z
  .object({ idTelefono: z.uuid(), numero: z.string(), tipo: phoneType, principal: z.boolean() })
  .meta({ id: 'Telefono' });

const paymentType = z.enum(['tarjeta_credito', 'tarjeta_debito', 'transferencia']);

/** Alta con el token de la página de tokenización; nunca un número de tarjeta (RN-08). */
export const newPaymentMethodSchema = z
  .strictObject({
    tipo: paymentType,
    token: z.string().regex(/^[A-Za-z0-9_-]{8,200}$/, 'Token inválido'),
    ultimosDigitos: z.string().regex(/^\d{4}$/, 'Se esperan 4 dígitos'),
    marca: z.enum(['visa', 'mastercard', 'american_express', 'otra']).optional().describe('Solo para tarjetas'),
    vencimiento: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/, 'Formato MM/AA').optional(),
    predeterminado: z.boolean().optional(),
  })
  .meta({ id: 'NuevoMetodoPago' });

export const paymentMethodChangeSchema = z.strictObject({ predeterminado: z.literal(true) }).meta({ id: 'CambioMetodoPago' });

/** Sin el token de la pasarela (RS-15). */
export const paymentMethodSchema = z
  .object({ idMetodoPago: z.uuid(), tipo: paymentType, ultimosDigitos: z.string().nullable(), marca: z.enum(['visa', 'mastercard', 'american_express', 'otra']).nullable(), vencimiento: z.string().nullable(), predeterminado: z.boolean(), fechaCreacion: z.string() })
  .meta({ id: 'MetodoPago' });

const notificationEvent = z.enum([
  'reserva_confirmada', 'personal_asignado', 'personal_en_camino', 'servicio_iniciado', 'servicio_completado',
  'pago_procesado', 'resena_recibida', 'ticket_respondido', 'incidencia_reportada',
  'reserva_cancelada', 'reembolso_procesado', 'ticket_abierto', 'verificacion_pendiente',
]);

export const preferencesChangeSchema = z
  .strictObject({
    preferencias: z.array(z.strictObject({ tipo: notificationEvent, activo: z.boolean() })).min(1).max(13)
      .refine((p) => new Set(p.map((x) => x.tipo)).size === p.length, { message: 'Tipo repetido' }),
  })
  .meta({ id: 'CambioPreferencias' });

export const preferencesSchema = z
  .object({ elementos: z.array(z.object({ tipo: notificationEvent, activo: z.boolean() })) })
  .meta({ id: 'Preferencias' });

/** Página de tokenización simulada: solo los últimos 4 dígitos. */
export const tokenizeQuerySchema = z.strictObject({ ultimos: z.string().regex(/^\d{4}$/, 'Se esperan 4 dígitos') }).meta({ id: 'ConsultaTokenizar' });
export const simulatedTokenSchema = z.object({ token: z.string(), ultimosDigitos: z.string() }).meta({ id: 'TokenSimulado' });

export const listOf = <T extends z.ZodType>(item: T, id: string) => z.object({ elementos: z.array(item) }).meta({ id });
