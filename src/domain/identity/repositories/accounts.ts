import type { Transaction } from '../../common/unit-of-work.js';
import type { AccountStatus, CompanyStatus } from '../actor.js';
import type { AdminLevel, Role } from '../roles.js';
export type { AdminLevel };

/** Cuenta tal como está en su tabla de perfil (CP2.3). */
export interface AccountRecord {
  role: Role;
  profileId: string;
  /** null si la credencial de Auth ya se borró. */
  authId: string | null;
  email: string;
  accountStatus: AccountStatus;
  level?: AdminLevel;
  companyId?: string;
  companyStatus?: CompanyStatus;
}

export interface NewProfile {
  role: Role;
  profileId: string;
  authId: string;
  email: string;
  firstNames: string;
  lastNames: string;
  /** Administrador. */
  level?: AdminLevel;
  /** Responsable: su empresa. */
  companyId?: string;
  /** Personal: su zona de cobertura (debe ser de `companyId`). */
  zoneId?: string;
  /** Hogar: teléfono principal (`telefono_usuario`). Responsable: `responsable_empresa.telefono`. */
  phone?: string;
  /** M-021 (BACKEND-3 §3.4): el administrador que creó la cuenta a nombre de otro (hogar, responsable o personal). */
  createdByAdmin?: string;
}

export interface ConsentRecord {
  authId: string;
  role: Role;
  policyVersion: string;
  /** Por dónde se aceptó: `app`, `web`, `alta_por_administrador`, `alta_por_empresa`, `script`… */
  channel: string;
  ip?: string | null;
}

/**
 * Perfiles de cuenta (módulo identity, mandato **LE**): `usuario`, `responsable_empresa`, `personal`,
 * `administrador` e `interno.consentimiento`. Toda escritura va dentro de la unidad de trabajo.
 */
export interface Accounts {
  find(role: Role, profileId: string, tx?: Transaction): Promise<AccountRecord | null>;
  /** Lanza ErrorValidacion `zona_invalida` si la zona del personal no es de su empresa. */
  insertProfile(profile: NewProfile, tx: Transaction): Promise<void>;
  updateEmail(role: Role, profileId: string, email: string, tx: Transaction): Promise<void>;
  /** Hogar, responsable y personal. El administrador no tiene estado en la base (su suspensión es el ban de Auth). */
  setAccountStatus(role: Exclude<Role, 'administrador'>, profileId: string, status: 'active' | 'suspended', tx: Transaction): Promise<void>;
  /** Responsables activos de la empresa, sin contar a `exceptManagerId`. */
  countOtherActiveManagers(companyId: string, exceptManagerId: string, tx?: Transaction): Promise<number>;
  delete(role: Role, profileId: string, tx: Transaction): Promise<void>;
  /** D-22: nombres "Usuario eliminado", correo `eliminado+<id>@poppins.invalid`, datos personales borrados y cuenta suspendida. */
  anonymize(role: Role, profileId: string, tx: Transaction): Promise<void>;
  recordConsent(consent: ConsentRecord, tx: Transaction): Promise<void>;
  /** La versión de la política que aceptó por última vez esa credencial; null si no hay constancia (B5.11). */
  latestConsentVersion(authId: string): Promise<string | null>;
  /** Cambia el nivel de un administrador (CP6.2). */
  setAdminLevel(adminId: string, level: AdminLevel, tx: Transaction): Promise<void>;
  /**
   * Superadmins distintos de `exceptAdminId`. Bloquea las filas de los superadmins (`for update`): dos degradaciones
   * simultáneas no pueden dejar el sistema sin ninguno (§6.2).
   */
  countOtherSuperadmins(exceptAdminId: string, tx: Transaction): Promise<number>;
}

/**
 * Historial de una cuenta (D-22), mandato **L**: filas de negocio que la referencian (reservas, tickets, mensajes,
 * incidencias, seguimiento, verificaciones, bitácora). No cuentan sus teléfonos, direcciones, preferencias ni otros
 * datos propios que se borran en cascada con el perfil.
 */
export interface AccountHistory {
  hasHistory(role: Role, profileId: string, tx?: Transaction): Promise<boolean>;
}
