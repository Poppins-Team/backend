import type { NivelAutenticacion } from './ports.js';
import type { NivelAdmin, Rol } from './roles.js';

/**
 * Contexto del actor de una petición autenticada (CP2.1). Lo arma el caso de uso `authenticate` a partir del JWT
 * verificado y del perfil leído de la base; los casos de uso lo reciben para autorizar y filtrar por dueño (RS-07).
 *
 * Los estados se normalizan a valores del dominio: la base usa los enums del Diagrama ER
 * (`activa`/`activo`, `suspendida`/`suspendido`, `invitado`…) y el repositorio los traduce.
 */
export type AccountStatus = 'active' | 'suspended' | 'invited';
export type CompanyStatus = 'pending' | 'certified' | 'suspended';
export type StaffVerificationStatus = 'pending' | 'verified' | 'rejected';

export interface ActorContext {
  authId: string;
  role: Rol;
  /** id de la fila de perfil: id_usuario, id_responsable, id_personal o id_administrador. */
  profileId: string;
  aal: NivelAutenticacion;
  /** Los administradores no tienen estado en la base: siempre `active` (su suspensión es el ban de Auth). */
  accountStatus: AccountStatus;
  /** Solo `responsable` y `personal`: la empresa (para el personal, la de su zona). */
  companyId?: string;
  companyStatus?: CompanyStatus;
  /** Solo `personal`. */
  verificationStatus?: StaffVerificationStatus;
  /** Solo `administrador`. */
  level?: NivelAdmin;
}
