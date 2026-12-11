import { z } from 'zod';
import { newStaffSchema, staffChangeSchema, staffDetailSchema } from '../company/team.schema.js';
import { adminReasonSchema } from './admin-reason.schema.js';

/**
 * BACKEND-3 G5: personal desde /admin. Los cuerpos son los de la empresa (§3.1), sin contraseña (D-1) y sin documentos
 * en el alta: los documentos se suben después con `POST /admin/personal/{id}/documentos`.
 */
export const newStaffAdminSchema = newStaffSchema.omit({ contrasena: true });

/** Lo que documenta OpenAPI: el mismo cuerpo con `motivo`. */
export const newStaffAdminBodySchema = newStaffAdminSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'NuevoPersonalAdmin' });
export const staffChangeAdminBodySchema = staffChangeSchema.safeExtend({ motivo: adminReasonSchema }).meta({ id: 'CambioPersonalAdmin' });

export const createdStaffSchema = staffDetailSchema
  .safeExtend({ correoEnviado: z.boolean().describe('Si Auth envió el correo para fijar la contraseña; si no, la persona lo pide con "olvidé mi contraseña"') })
  .meta({ id: 'PersonalCreado' });
