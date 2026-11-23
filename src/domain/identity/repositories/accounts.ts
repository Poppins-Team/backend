import type { Transaccion } from '../../common/unit-of-work.js';
import type { AccountStatus, CompanyStatus } from '../actor.js';
import type { NivelAdmin, Rol } from '../roles.js';
export type { NivelAdmin };

/** Cuenta tal como está en su tabla de perfil (CP2.3). */
export interface AccountRecord {
  role: Rol;
  profileId: string;
  /** null si la credencial de Auth ya se borró. */
  authId: string | null;
  email: string;
  accountStatus: AccountStatus;
  level?: NivelAdmin;
  companyId?: string;
  companyStatus?: CompanyStatus;
}

export interface NewProfile {
  role: Rol;
  profileId: string;
  authId: string;
  email: string;
  firstNames: string;
  lastNames: string;
  /** Administrador. */
  level?: NivelAdmin;
  /** Responsable: su empresa. */
  companyId?: string;
  /** Personal: su zona de cobertura (debe ser de `companyId`). */
  zoneId?: string;
  /** Hogar: teléfono principal (`telefono_usuario`). Responsable: `responsable_empresa.telefono`. */
  phone?: string;
}

export interface ConsentRecord {
  authId: string;
  role: Rol;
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
  find(role: Rol, profileId: string, tx?: Transaccion): Promise<AccountRecord | null>;
  /** Lanza ErrorValidacion `zona_invalida` si la zona del personal no es de su empresa. */
  insertProfile(profile: NewProfile, tx: Transaccion): Promise<void>;
  updateEmail(role: Rol, profileId: string, email: string, tx: Transaccion): Promise<void>;
  /** Hogar, responsable y personal. El administrador no tiene estado en la base (su suspensión es el ban de Auth). */
  setAccountStatus(role: Exclude<Rol, 'administrador'>, profileId: string, status: 'active' | 'suspended', tx: Transaccion): Promise<void>;
  /** Responsables activos de la empresa, sin contar a `exceptManagerId`. */
  countOtherActiveManagers(companyId: string, exceptManagerId: string, tx?: Transaccion): Promise<number>;
  delete(role: Rol, profileId: string, tx: Transaccion): Promise<void>;
  /** D-22: nombres "Usuario eliminado", correo `eliminado+<id>@poppins.invalid`, datos personales borrados y cuenta suspendida. */
  anonymize(role: Rol, profileId: string, tx: Transaccion): Promise<void>;
  recordConsent(consent: ConsentRecord, tx: Transaccion): Promise<void>;
  /** Cambia el nivel de un administrador (CP6.2). */
  setAdminLevel(adminId: string, level: NivelAdmin, tx: Transaccion): Promise<void>;
  /**
   * Superadmins distintos de `exceptAdminId`. Bloquea las filas de los superadmins (`for update`): dos degradaciones
   * simultáneas no pueden dejar el sistema sin ninguno (§6.2).
   */
  countOtherSuperadmins(exceptAdminId: string, tx: Transaccion): Promise<number>;
}

/**
 * Historial de una cuenta (D-22), mandato **L**: filas de negocio que la referencian (reservas, tickets, mensajes,
 * incidencias, seguimiento, verificaciones, bitácora). No cuentan sus teléfonos, direcciones, preferencias ni otros
 * datos propios que se borran en cascada con el perfil.
 */
export interface AccountHistory {
  hasHistory(role: Rol, profileId: string, tx?: Transaccion): Promise<boolean>;
}
