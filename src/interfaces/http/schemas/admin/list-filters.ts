import { z } from 'zod';

/** Piezas comunes de las listas del administrador (Anexo C): búsqueda `q`, rango de fechas, orden y dirección (D-1, D-2). */
export const searchText = z.string().trim().min(1).max(100);
export const sortDirection = z.enum(['asc', 'desc']).describe('Por defecto desc');
export const dateRange = {
  desde: z.coerce.date().optional().describe('Desde esta fecha (incluida)'),
  hasta: z.coerce.date().optional().describe('Hasta esta fecha (excluida)'),
};
/** `?requiereRevision=true`: un booleano en la URL llega como texto. */
export const booleanFlag = z.enum(['true', 'false']);
export const pagination = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};
