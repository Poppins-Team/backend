import type { Transaccion } from '../../common/unit-of-work.js';

/**
 * Cambios de identidad que dispara una decisión de administración (módulo identity, mandato **LE**, CP6.1): activar
 * a los responsables invitados al certificar la empresa (D-30) y fijar el estado de verificación del personal.
 */
export interface AdminIdentityChanges {
  /** Pasa a `activo` a los responsables `invitado` de la empresa. Devuelve cuántos. */
  activateInvitedManagers(companyId: string, tx: Transaccion): Promise<number>;
  setStaffVerification(staffId: string, status: 'verificado' | 'rechazado', tx: Transaccion): Promise<void>;
}
