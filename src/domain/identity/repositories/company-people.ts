import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `estado_disponibilidad_personal`. */
export const STAFF_AVAILABILITY = ['disponible', 'no_disponible', 'vacaciones'] as const;
export type StaffAvailability = (typeof STAFF_AVAILABILITY)[number];

export interface StaffMember {
  staffId: string;
  firstNames: string;
  lastNames: string;
  email: string;
  /** Ruta de la foto en el bucket privado `perfiles` (se entrega con URL firmada). */
  photoPath: string | null;
  zoneId: string;
  zoneName: string;
  accountStatus: 'activa' | 'suspendida';
  verificationStatus: 'pendiente' | 'aprobada' | 'rechazada';
  availability: StaffAvailability;
  createdAt: Date;
}

export interface Manager {
  managerId: string;
  firstNames: string;
  lastNames: string;
  email: string;
  phone: string | null;
  accountStatus: 'invitado' | 'activo' | 'suspendido';
  invitedAt: Date;
  activatedAt: Date | null;
}

export interface StaffChanges {
  firstNames?: string;
  lastNames?: string;
  zoneId?: string;
  availability?: StaffAvailability;
}

/**
 * Personal y responsables vistos por su empresa (módulo identity, mandato **LE**: `personal`, `responsable_empresa`).
 * Todo filtra por empresa: lo de otra empresa es inexistente (RS-07). El documento de identidad nunca se lee aquí.
 */
export interface CompanyPeople {
  listStaff(companyId: string): Promise<StaffMember[]>;
  getStaff(companyId: string, staffId: string, tx?: Transaction): Promise<StaffMember | null>;
  /**
   * `zone_not_in_company` si la zona nueva no existe; `zone_in_other_company` si es de otra empresa (BACKEND-3 G5: sería
   * cambiar de empresa). La FK solo garantiza que la zona existe.
   */
  updateStaff(companyId: string, staffId: string, changes: StaffChanges, tx: Transaction): Promise<'ok' | 'not_found' | 'zone_not_in_company' | 'zone_in_other_company'>;
  /** Guarda la ruta de la foto nueva y devuelve la anterior; null si el personal no es de la empresa. */
  setPhoto(companyId: string, staffId: string, photoPath: string, tx: Transaction): Promise<{ previous: string | null } | null>;
  listManagers(companyId: string): Promise<Manager[]>;
  /** D-31: un reenvío de documentos tras un rechazo vuelve a dejar al personal `pendiente` de verificación. */
  markVerificationPending(companyId: string, staffId: string, tx: Transaction): Promise<void>;
}
