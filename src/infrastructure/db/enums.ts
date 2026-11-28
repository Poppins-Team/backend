import { InternalError } from '../../shared/errors.js';

/**
 * Convierte un valor leído de la base a un enum conocido. Un valor fuera de la lista indica que el esquema y el
 * código no coinciden: es un error interno, no un dato del cliente.
 */
export function toEnum<T extends string>(value: unknown, allowed: readonly T[], enumName: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
  throw new InternalError(undefined, undefined, new Error(`Valor inesperado para el enum ${enumName}`));
}
