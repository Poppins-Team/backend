import { z } from 'zod';

/** BACKEND-3 §3.4: el motivo de toda escritura del administrador, de 5 a 500 caracteres (sin contar los espacios de los extremos). */
export const ADMIN_REASON_MIN = 5;
export const ADMIN_REASON_MAX = 500;
export const adminReasonSchema = z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX)
  .describe('Por qué el administrador hace el cambio (5 a 500 caracteres); queda en la bitácora');

/** Cuerpo de una escritura del administrador que no lleva otros datos (borrar, activar…). */
export const adminReasonBodySchema = z.strictObject({ motivo: adminReasonSchema }).meta({ id: 'MotivoAdministrador' });
