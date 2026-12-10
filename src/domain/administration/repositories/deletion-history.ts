import type { Transaction } from '../../common/unit-of-work.js';
import type { DeletableEntity } from '../deletion-policy.js';

/** Lectura del historial de un registro (BACKEND-3 §3.6). Mandato **L**: cruza tablas de otros módulos sin escribir. */
export interface DeletionHistory {
  /** Las tablas de `DELETION_RULES[entity].history` que tienen al menos una fila que apunta al registro. */
  dependents(entity: DeletableEntity, id: string, tx?: Transaction): Promise<string[]>;
}
