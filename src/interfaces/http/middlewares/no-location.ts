import type { RequestHandler } from 'express';
import { ValidationError } from '../../../shared/errors.js';

/**
 * RN-13 / CP5.1: la posición del personal viaja solo por Realtime; ninguna ruta la recibe. Este guardia corre en
 * todas las rutas (también las que no tienen esquema de cuerpo, como las acciones en campo o las subidas) y rechaza
 * con 400 cualquier campo de ubicación en el cuerpo JSON, en los campos de texto de un multipart o en la consulta.
 */
export const LOCATION_FIELDS: readonly string[] = ['lat', 'lng', 'ubicacion', 'posicion'];

const FORBIDDEN = new Set(LOCATION_FIELDS.map((f) => f.toLowerCase()));
const MAX_DEPTH = 8;

function findLocationKeys(value: unknown, path: string, depth: number, found: string[]): void {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => findLocationKeys(item, `${path}[${i}]`, depth + 1, found));
    return;
  }
  for (const [key, inner] of Object.entries(value)) {
    const where = path ? `${path}.${key}` : key;
    if (FORBIDDEN.has(key.toLowerCase())) found.push(where);
    findLocationKeys(inner, where, depth + 1, found);
  }
}

export function rejectLocationFields(): RequestHandler {
  return (req, _res, next) => {
    const found: string[] = [];
    findLocationKeys(req.body, '', 0, found);
    findLocationKeys(req.query, '', 0, found);
    if (found.length === 0) {
      next();
      return;
    }
    next(new ValidationError('La API no recibe ubicaciones (RN-13)', {
      campos: found.map((field) => ({ campo: field, problema: 'campo no permitido: la ubicación no pasa por la API' })),
    }, 'validation_error'));
  };
}
