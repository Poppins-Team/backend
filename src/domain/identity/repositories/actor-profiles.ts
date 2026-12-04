import type { AccountStatus, CompanyStatus, StaffVerificationStatus } from '../actor.js';
import type { AdminLevel, Role } from '../roles.js';

/** Perfil mínimo para armar el contexto del actor (CP2.1). */
export interface ActorProfileRecord {
  profileId: string;
  /** `id_auth` guardado en el perfil; null si la credencial ya se borró. */
  authId: string | null;
  accountStatus: AccountStatus;
  companyId?: string;
  companyStatus?: CompanyStatus;
  verificationStatus?: StaffVerificationStatus;
  level?: AdminLevel;
}

/**
 * Puerto de lectura de perfiles para la autenticación. Mandato **L** (§5.3): solo `select`.
 * Lee la tabla de perfil del rol y, para responsable y personal, el estado de su empresa.
 */
export interface ActorProfiles {
  /** Perfil de `role` con ese id, o null si no existe. `profileId` ya viene validado como uuid. */
  find(role: Role, profileId: string): Promise<ActorProfileRecord | null>;
}
