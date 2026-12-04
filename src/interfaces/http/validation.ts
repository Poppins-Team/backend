import type { Request } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../../shared/errors.js';

/**
 * Un problema de validación, seguro para el cliente: el campo y qué falla (sin repetir el valor recibido). Sus claves
 * son parte del contrato JSON (`error.detalles.campos`), por eso siguen en español.
 */
export interface FieldProblem {
  campo: string;
  problema: string;
}

/**
 * Valida el cuerpo con un esquema zod estricto (D-4, RS-08): un campo no previsto, un tipo distinto o un valor fuera
 * de rango → 400 `validation_error` con la lista de campos. Devuelve el cuerpo ya tipado.
 */
export function parseBody<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  const result = schema.safeParse(req.body ?? {});
  if (result.success) return result.data;
  const fields: FieldProblem[] = result.error.issues.map((issue) => ({
    campo: issue.code === 'unrecognized_keys' ? issue.keys.join(', ') : issue.path.join('.') || '(cuerpo)',
    problema: issue.code === 'unrecognized_keys' ? 'campo no permitido' : issue.message,
  }));
  throw new ValidationError('La petición no es válida', { campos: fields }, 'validation_error');
}

/** Igual que `parseBody` pero sobre `req.query`: los parámetros llegan como texto (los esquemas usan `z.coerce`). */
export function parseQuery<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  return parseBody(schema, { body: { ...req.query } } as Request);
}
