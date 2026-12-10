import { z } from 'zod';
import { accountSchema } from './accounts.schema.js';
import { adminReasonSchema } from './admin-reason.schema.js';

/** BACKEND-3 G3: hogares desde /admin. Cuerpos estrictos (RS-08); el motivo lo quita el middleware antes del controlador. */
const name = z.string().trim().min(1, 'Obligatorio').max(100, 'Máximo 100 caracteres');
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido');
const email = z.email('Correo inválido').max(254);
const policyVersion = z.string().trim().min(1, 'Obligatoria').max(50)
  .describe('Versión de la política de privacidad que la persona aceptó al pedir el alta (queda con canal alta_por_administrador)');

const newHouseholdShape = { nombres: name, apellidos: name, correo: email, telefono: phone.optional(), versionPolitica: policyVersion };
const changeShape = {
  nombres: name.optional(), apellidos: name.optional(),
  telefono: phone.nullable().optional().describe('El teléfono principal; null lo borra'),
  correo: email.optional().describe('Mismo camino que el cambio de credenciales: cambia el correo en Auth y en el perfil'),
};
const someChange = (b: Record<string, unknown>) => Object.keys(b).length > 0;

/** Lo que valida el controlador. */
export const newHouseholdSchema = z.strictObject(newHouseholdShape);
export const householdChangeSchema = z.strictObject(changeShape).refine(someChange, { message: 'No hay cambios' });

/** Lo que documenta OpenAPI: el mismo cuerpo con `motivo`. */
export const newHouseholdBodySchema = z.strictObject({ ...newHouseholdShape, motivo: adminReasonSchema }).meta({ id: 'NuevoHogarAdmin' });
export const householdChangeBodySchema = z.strictObject({ ...changeShape, motivo: adminReasonSchema })
  .refine(someChange, { message: 'No hay cambios' }).meta({ id: 'CambioHogarAdmin' });

export const createdHouseholdSchema = accountSchema
  .safeExtend({ correoEnviado: z.boolean().describe('Si Auth envió el correo para fijar la contraseña; si no, la persona lo pide con "olvidé mi contraseña"') })
  .meta({ id: 'HogarCreado' });

/** Un método de pago visto por el administrador (G3.5): tipo, marca, últimos 4 dígitos y vencimiento; nunca el token. */
export const adminPaymentMethodSchema = z
  .object({
    idMetodoPago: z.uuid(), tipo: z.enum(['tarjeta_credito', 'tarjeta_debito', 'transferencia']),
    marca: z.string().nullable(), ultimosDigitos: z.string().nullable(), vencimiento: z.string().nullable(), predeterminado: z.boolean(),
  })
  .meta({ id: 'MetodoPagoAdmin' });

export const adminPaymentMethodsSchema = z.object({ elementos: z.array(adminPaymentMethodSchema) }).meta({ id: 'ListaMetodosPagoAdmin' });
