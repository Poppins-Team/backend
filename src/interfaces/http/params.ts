import type { Request } from 'express';
import { NoEncontrado } from '../../shared/errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Id de recurso de la ruta (`/:id`). Los ids expuestos son UUID (RS-07); uno con otra forma no puede existir, así
 * que se responde 404 igual que uno ajeno o inexistente (no se revela nada distinto).
 */
export function resourceId(req: Request, name = 'id'): string {
  const value = req.params[name];
  if (typeof value !== 'string' || !UUID.test(value)) throw new NoEncontrado('Recurso no encontrado');
  return value.toLowerCase();
}
