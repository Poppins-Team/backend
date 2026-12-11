import { Forbidden, NotFound } from '../../shared/errors.js';
import type { ActorContext } from '../identity/actor.js';

/**
 * BACKEND-3 §3.1 (cláusula de fusión): el administrador usa el mismo caso de uso que el dueño del dato, con él como
 * actor y el dueño indicado aparte. `profileId` es el perfil a cuyo nombre actúa (el hogar, por ejemplo) y `reason`
 * el motivo que exige §3.4 y que va a la bitácora.
 */
export interface OnBehalf {
  profileId: string;
  reason: string;
}

/**
 * El dueño del dato para un caso de uso: el propio actor, o el perfil indicado si el actor es un administrador.
 * Un administrador sin `onBehalf`, o cualquier otro rol con él, es un error de programación de la ruta: 403.
 */
export function ownerOf(actor: ActorContext, onBehalf: OnBehalf | undefined): string {
  if (actor.role === 'administrador') {
    if (!onBehalf) throw new Forbidden('El administrador debe indicar a nombre de quién actúa', 'forbidden');
    return onBehalf.profileId;
  }
  if (onBehalf) throw new Forbidden('Solo un administrador actúa a nombre de otro', 'forbidden');
  return actor.profileId;
}

/**
 * BACKEND-3 G4: lo mismo para lo que es de una empresa (perfil, zonas, servicios, cupos, responsables). `companyId` es
 * la empresa a cuyo nombre actúa el administrador; en una lectura el motivo va vacío (no hay bitácora).
 */
export interface OnBehalfOfCompany {
  companyId: string;
  reason: string;
}

/**
 * La empresa dueña del dato: la del responsable, o la indicada si el actor es un administrador. Mismas reglas que
 * `ownerOf`; un responsable sin empresa en el contexto (no debería pasar tras autorizar) es 404.
 */
export function companyOwnerOf(actor: ActorContext, onBehalf: OnBehalfOfCompany | undefined): string {
  if (actor.role === 'administrador') {
    if (!onBehalf) throw new Forbidden('El administrador debe indicar a nombre de quién actúa', 'forbidden');
    return onBehalf.companyId;
  }
  if (onBehalf) throw new Forbidden('Solo un administrador actúa a nombre de otro', 'forbidden');
  if (!actor.companyId) throw new NotFound('Recurso no encontrado');
  return actor.companyId;
}
