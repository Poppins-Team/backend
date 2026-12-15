import type { Transaction } from '../../common/unit-of-work.js';

/** Estado operativo de la empresa (enum `estado_operativo_empresa`). */
export type CompanyOperationalStatus = 'pendiente' | 'certificada' | 'suspendida';

export interface CompanyProfileAdmin {
  companyId: string;
  /** La razón social y el RNC no se editan desde la empresa: los cambia un administrador (CP4.1). */
  legalName: string;
  rnc: string;
  businessEmail: string;
  fiscalAddress: string;
  tradeName: string;
  description: string | null;
  phone: string;
  /** Ruta del logo en el bucket privado `perfiles` (se entrega con URL firmada). */
  logoPath: string | null;
  bank: string | null;
  accountNumber: string | null;
  status: CompanyOperationalStatus;
  certifiedAt: Date | null;
  commissionRate: number | null;
  rating: number;
  totalReviews: number;
}

/** Campos que la empresa edita de su perfil. `null` borra el valor. */
export interface CompanyProfileChanges {
  tradeName?: string;
  description?: string | null;
  phone?: string;
  bank?: string | null;
  accountNumber?: string | null;
}

/**
 * BACKEND-3 G4: lo que solo el administrador cambia del perfil (los datos del registro). Un RNC o correo empresarial
 * que ya usa otra empresa es 409 `duplicate_company`.
 */
export interface CompanyLegalChanges {
  legalName?: string;
  rnc?: string;
  businessEmail?: string;
  fiscalAddress?: string;
}

/** Todo lo editable del perfil: lo de la empresa más, solo para el administrador, los datos del registro. */
export type CompanyAllProfileChanges = CompanyProfileChanges & CompanyLegalChanges;

export interface CompanyZone {
  zoneId: string;
  zone: string;
  province: string;
  /** Personal asignado a la zona: una zona con personal no se borra. */
  staffCount: number;
  /** BACKEND-3 G2 (D-4): sector del catálogo; nulo si la zona es solo texto. */
  sectorId?: string | null;
}

export interface OfferedService {
  categoryId: string;
  categoryName: string;
  description: string | null;
  priceCents: number;
  durationMinutes: number;
  /** Pausada por la empresa: no sale en la comparación ni se puede reservar (M-015). */
  active: boolean;
  /** Precio referencial de la categoría en centavos, o null si no tiene referencia. */
  referencePriceCents: number | null;
  /** Duración referencial de la categoría en minutos, o null si no tiene referencia. */
  referenceDurationMinutes: number | null;
}

export interface OfferedAddon {
  addonId: string;
  name: string;
  priceCents: number;
  active: boolean;
}

/** Cambios de una oferta (PUT): lo que no viene se conserva; al crearla hacen falta el precio y la duración. */
export interface ServiceChanges {
  priceCents?: number;
  durationMinutes?: number;
  description?: string | null;
  active?: boolean;
}

/**
 * Gestión de la empresa por su responsable (módulo catalog, mandato **LE**: `empresa`, `zona_empresa`,
 * `servicio_empresa`, `empresa_servicio_adicional`). Todas las operaciones filtran por `companyId`: un recurso de otra
 * empresa se comporta como inexistente (RS-07).
 */
export interface CompanyAdmin {
  profile(companyId: string, tx?: Transaction): Promise<CompanyProfileAdmin | null>;
  updateProfile(companyId: string, changes: CompanyAllProfileChanges, tx: Transaction): Promise<void>;
  /** Cambia la ruta del logo y devuelve la anterior (para borrarla del almacén). */
  setLogo(companyId: string, logoPath: string, tx: Transaction): Promise<{ previous: string | null }>;

  zones(companyId: string): Promise<CompanyZone[]>;
  addZone(companyId: string, zone: { zone: string; province: string; sectorId?: string | null }, tx: Transaction): Promise<CompanyZone>;
  /** `sectorId: null` quita la referencia al catálogo. */
  updateZone(companyId: string, zoneId: string, changes: { zone?: string; province?: string; sectorId?: string | null }, tx: Transaction): Promise<CompanyZone | null>;
  /** `has_staff` si la zona tiene personal (no se borra). */
  deleteZone(companyId: string, zoneId: string, tx: Transaction): Promise<'deleted' | 'not_found' | 'has_staff'>;
  /** ¿La zona es de esta empresa? (la FK solo garantiza que existe). */
  zoneBelongs(companyId: string, zoneId: string, tx?: Transaction): Promise<boolean>;

  services(companyId: string): Promise<OfferedService[]>;
  /** `no_category` si la categoría no existe. Un cambio de precio no toca las reservas: sus precios están congelados (RN-07). */
  upsertService(companyId: string, categoryId: string, s: ServiceChanges, tx: Transaction): Promise<'ok' | 'no_category'>;
  deleteService(companyId: string, categoryId: string, tx: Transaction): Promise<boolean>;

  addons(companyId: string): Promise<OfferedAddon[]>;
  upsertAddon(companyId: string, addonId: string, a: { priceCents?: number; active?: boolean }, tx: Transaction): Promise<'ok' | 'no_addon'>;
  deleteAddon(companyId: string, addonId: string, tx: Transaction): Promise<boolean>;
}
