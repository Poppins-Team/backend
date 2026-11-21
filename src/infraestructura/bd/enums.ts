import { ErrorInterno } from '../../compartido/errores.js';

/**
 * Convierte un valor leído de la base a un enum conocido. Un valor fuera de la lista indica que el esquema y el
 * código no coinciden: es un error interno, no un dato del cliente.
 */
export function aEnum<T extends string>(valor: unknown, permitidos: readonly T[], nombreEnum: string): T {
  if (typeof valor === 'string' && (permitidos as readonly string[]).includes(valor)) return valor as T;
  throw new ErrorInterno(undefined, undefined, new Error(`Valor inesperado para el enum ${nombreEnum}`));
}
