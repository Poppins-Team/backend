import type { RequestHandler } from 'express';
import { z } from 'zod';
import { ValidationError } from '../../../shared/errors.js';
import { setAdminReason } from '../request-context.js';

/** BACKEND-3 §3.4: el motivo de toda escritura del administrador, de 5 a 500 caracteres (sin contar los espacios de los extremos). */
export const ADMIN_REASON_MIN = 5;
export const ADMIN_REASON_MAX = 500;
export const adminReasonSchema = z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX)
  .describe('Por qué el administrador hace el cambio (5 a 500 caracteres); queda en la bitácora');

/**
 * Exige `motivo` en el cuerpo (JSON o campo de texto de un multipart), lo guarda para el controlador y lo quita del
 * cuerpo: así la ruta del administrador valida el resto con el mismo esquema estricto que usa la empresa o el hogar
 * (cláusula de fusión, §3.1). Sin motivo o fuera de rango → 400 `validation_error` con el campo `motivo`.
 */
export function requireAdminReason(): RequestHandler {
  return (req, res, next) => {
    const body: unknown = req.body;
    const raw = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).motivo : undefined;
    const parsed = adminReasonSchema.safeParse(raw);
    if (!parsed.success) {
      const problem = raw === undefined ? 'es obligatorio' : `debe tener de ${ADMIN_REASON_MIN} a ${ADMIN_REASON_MAX} caracteres`;
      next(new ValidationError('La petición no es válida', { campos: [{ campo: 'motivo', problema: problem }] }, 'validation_error'));
      return;
    }
    delete (body as Record<string, unknown>).motivo;
    setAdminReason(res, parsed.data);
    next();
  };
}
