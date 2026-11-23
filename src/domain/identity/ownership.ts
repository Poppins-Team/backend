import { NoEncontrado } from '../../shared/errors.js';
import type { ActorContext } from './actor.js';

/**
 * Propiedad del recurso (RS-07, §6.5). Los casos de uso reciben el actor y piden a sus repositorios solo lo que le
 * pertenece, con el alcance que devuelve `ownerScope`:
 * - hogar: sus direcciones, métodos, reservas, pagos, reseñas, tickets y notificaciones (`id_usuario`);
 * - responsable: su empresa y lo de ella (`id_empresa`);
 * - personal: solo las reservas donde es el asignado (`id_personal`);
 * - administrador: alcance global; lo limitan su nivel y la ruta.
 * Un recurso que existe pero es ajeno se responde igual que uno inexistente: 404, nunca 403.
 */
export type OwnerScope =
  | { kind: 'household'; userId: string }
  | { kind: 'company'; companyId: string }
  | { kind: 'staff'; staffId: string; companyId: string }
  | { kind: 'admin' };

export function ownerScope(actor: ActorContext): OwnerScope {
  switch (actor.role) {
    case 'hogar':
      return { kind: 'household', userId: actor.profileId };
    case 'responsable':
      return { kind: 'company', companyId: required(actor.companyId) };
    case 'personal':
      return { kind: 'staff', staffId: actor.profileId, companyId: required(actor.companyId) };
    case 'administrador':
      return { kind: 'admin' };
  }
}

/** El resultado de un repositorio ya filtrado por dueño: si no hay nada, el recurso "no existe" para este actor. */
export function foundOrNotFound<T>(value: T | null | undefined, message = 'Recurso no encontrado'): T {
  if (value === null || value === undefined) throw new NoEncontrado(message);
  return value;
}

/** Comprueba la propiedad de un recurso ya leído (para lecturas que no pueden filtrar en la consulta). */
export function ensureOwnedBy(actor: ActorContext, owner: { userId?: string | null; companyId?: string | null; staffId?: string | null }): void {
  const scope = ownerScope(actor);
  const owned =
    scope.kind === 'admin'
    || (scope.kind === 'household' && owner.userId === scope.userId)
    || (scope.kind === 'company' && owner.companyId === scope.companyId)
    || (scope.kind === 'staff' && owner.staffId === scope.staffId);
  if (!owned) throw new NoEncontrado('Recurso no encontrado');
}

function required(companyId: string | undefined): string {
  // Un responsable o personal sin empresa indica un perfil corrupto: no se le da acceso a nada.
  if (!companyId) throw new NoEncontrado('Recurso no encontrado');
  return companyId;
}
