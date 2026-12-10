import { ALTERNATIVE_MESSAGES, deletionVerdict } from '../../domain/administration/deletion-policy.js';
import type { DeletionHistory } from '../../domain/administration/repositories/deletion-history.js';
import { Conflict } from '../../shared/errors.js';
import type { AssertDeletable } from './contract.js';

/** BACKEND-3 §3.6: la regla de borrado para todo `DELETE` del administrador; los módulos la reciben por el contrato. */
export function createAssertDeletable(deps: { history: DeletionHistory }): AssertDeletable {
  return async (entity, id, tx) => {
    const verdict = deletionVerdict(entity, await deps.history.dependents(entity, id, tx));
    if (verdict.kind === 'has_history') {
      throw new Conflict(ALTERNATIVE_MESSAGES[verdict.instead], 'has_history', { dependencias: verdict.dependents, alternativa: verdict.instead });
    }
  };
}
