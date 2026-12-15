import type { Transaction } from '../../common/unit-of-work.js';
import type { AccountStatus, CompanyStatus, StaffVerificationStatus } from '../actor.js';
import type { AdminLevel, Role } from '../roles.js';

/** Lo que ve cada rol de sí mismo en `GET /yo` (CP2.4). Nunca incluye datos cifrados ni ids de Auth. */
export interface OwnProfileView {
  role: Role;
  profileId: string;
  firstNames: string;
  lastNames: string;
  email: string;
  accountStatus: AccountStatus;
  phone: string | null;
  /** Miembro desde (B0): fecha de alta de la cuenta. */
  createdAt: Date;
  company?: { companyId: string; tradeName: string; status: CompanyStatus };
  verificationStatus?: StaffVerificationStatus;
  /** Solo personal (B5.9, B5.13): disponibilidad y motivo de la última decisión de verificación. */
  availability?: 'disponible' | 'no_disponible' | 'vacaciones';
  verificationNotes?: string;
  level?: AdminLevel;
  /** B5.11: la versión vigente de la política y la que aceptó (si hay constancia). Lo arma el servicio, no la base de perfiles. */
  policy?: { current: string; accepted?: string };
}

/** Campos que el propio usuario puede cambiar (lista blanca por rol en la capa HTTP). */
export interface OwnProfileChanges {
  firstNames?: string;
  lastNames?: string;
  /** null borra el teléfono. Para el administrador no aplica. */
  phone?: string | null;
}

/** Perfil propio (módulo identity, mandato **LE**). */
export interface OwnProfiles {
  get(role: Role, profileId: string): Promise<OwnProfileView | null>;
  update(role: Role, profileId: string, changes: OwnProfileChanges, tx: Transaction): Promise<void>;
}
