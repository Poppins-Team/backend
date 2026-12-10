import { z } from 'zod';

/** BACKEND-3 §3.4: el motivo de toda escritura del administrador, de 5 a 500 caracteres (sin contar los espacios de los extremos). */
export const ADMIN_REASON_MIN = 5;
export const ADMIN_REASON_MAX = 500;
export const adminReasonSchema = z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX)
  .describe('Por qué el administrador hace el cambio (5 a 500 caracteres); queda en la bitácora');

/** Cuerpo de una escritura del administrador que no lleva otros datos (borrar, activar…). */
export const adminReasonBodySchema = z.strictObject({ motivo: adminReasonSchema }).meta({ id: 'MotivoAdministrador' });

/**
 * El cuerpo que documenta OpenAPI para una escritura del administrador que reutiliza el esquema de otro rol (§3.1):
 * el mismo cuerpo, con sus reglas, más `motivo`. El controlador valida con el esquema original, porque el middleware
 * ya quitó el motivo.
 */
export function withAdminReason<S extends z.ZodObject>(schema: S, id: string) {
  return schema.safeExtend({ motivo: adminReasonSchema }).meta({ id });
}
