import type { NewCompany } from '../../domain/catalog/repositories/companies.js';
import type {
  AddonView, CategoryView, CompanyCard, CompanyProfile, CompanySort, FeaturedCompany, ReviewView, SlotView,
} from '../../domain/catalog/repositories/comparison-queries.js';
import type {
  CompanyAllProfileChanges, CompanyOperationalStatus, CompanyProfileAdmin, CompanyZone, OfferedAddon, OfferedService, ServiceChanges,
} from '../../domain/catalog/repositories/company-admin.js';
import type { OnBehalfOfCompany } from '../../domain/administration/on-behalf.js';
import type { AddonRecord, CategoryInput, CategoryRecord } from '../../domain/catalog/repositories/catalog-admin.js';
import type { SectorFilter, SectorInput, SectorRecord } from '../../domain/catalog/repositories/sectors.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { VerificationRecord } from '../administration/contract.js';
export type { NewCompany };

/** Contrato del módulo catalog: alta de una empresa `pendiente` con sus zonas (D-30), dentro de la transacción dada. */
export type RegisterPendingCompany = (company: NewCompany, tx: Transaction) => Promise<void>;

export type { AddonView, CategoryView, CompanyCard, CompanyProfile, CompanySort, FeaturedCompany, ReviewView, SlotView } from '../../domain/catalog/repositories/comparison-queries.js';
export { COMPANY_SORTS } from '../../domain/catalog/repositories/comparison-queries.js';

export interface CompareInput {
  categoryId: string;
  addressId: string;
  from?: Date;
  to?: Date;
  maxPriceCents?: number;
  minRating?: number;
  onlyAvailable: boolean;
  sort: CompanySort;
  page?: number;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

/** Catálogo y comparación (CP3.1). */
export interface CatalogService {
  categories(): Promise<CategoryView[]>;
  addons(): Promise<AddonView[]>;
  /** RF-02. `householdId` es el perfil del hogar que compara. 404 si la dirección no es suya. */
  compare(householdId: string, input: CompareInput): Promise<Page<CompanyCard>>;
  /** DC-15: hasta 6 empresas certificadas, por calificación y total de reseñas, con el precio desde. */
  featured(): Promise<FeaturedCompany[]>;
  /** RF-03. 404 si no existe o no está certificada. Incluye una página de reseñas visibles. */
  companyProfile(companyId: string, reviews: { page?: number; limit?: number }): Promise<{ profile: CompanyProfile; reviews: Page<ReviewView> }>;
  /** 404 si la empresa no está certificada o no ofrece la categoría. */
  freeSlots(companyId: string, categoryId: string, from?: Date, to?: Date): Promise<SlotView[]>;
}

export type {
  CompanyAllProfileChanges, CompanyLegalChanges, CompanyOperationalStatus, CompanyProfileChanges, CompanyZone, OfferedAddon, OfferedService,
} from '../../domain/catalog/repositories/company-admin.js';
export type { OnBehalfOfCompany };

/** Perfil de la empresa para su responsable: el logo va como URL firmada de corta duración (RS-16). */
export interface CompanyProfileView extends Omit<CompanyProfileAdmin, 'logoPath'> {
  logoUrl: string | null;
}

/** Documento de verificación reenviado por la empresa (uno de cada tipo). */
export interface CompanyDocumentUpload {
  type: string;
  content: Buffer;
}

/**
 * Gestión de la empresa por su responsable (CP4.1, RF-08). Todo se resuelve contra `actor.companyId`: lo de otra
 * empresa es 404 (RS-07). Las puertas de D-30 (empresa pendiente o suspendida) las aplica la autorización de la ruta.
 *
 * BACKEND-3 G4 (§3.1): el administrador usa estos mismos casos de uso con `onBehalf` (la empresa y el motivo); cada
 * escritura suya deja la bitácora en la misma transacción. Solo él cambia los datos del registro (`CompanyLegalChanges`).
 */
export interface CompanyManagementService {
  getProfile(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<CompanyProfileView>;
  updateProfile(actor: ActorContext, changes: CompanyAllProfileChanges, onBehalf?: OnBehalfOfCompany): Promise<CompanyProfileView>;
  setLogo(actor: ActorContext, content: Buffer, onBehalf?: OnBehalfOfCompany): Promise<CompanyProfileView>;
  listZones(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<CompanyZone[]>;
  /** D-4: con `sectorId`, la zona y la provincia salen del catálogo; sin él, las dos son obligatorias. */
  addZone(actor: ActorContext, zone: ZoneInput, onBehalf?: OnBehalfOfCompany): Promise<CompanyZone>;
  updateZone(actor: ActorContext, zoneId: string, changes: ZoneInput, onBehalf?: OnBehalfOfCompany): Promise<CompanyZone>;
  deleteZone(actor: ActorContext, zoneId: string, onBehalf?: OnBehalfOfCompany): Promise<void>;
  listServices(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<OfferedService[]>;
  putService(actor: ActorContext, categoryId: string, s: ServiceChanges, onBehalf?: OnBehalfOfCompany): Promise<OfferedService>;
  deleteService(actor: ActorContext, categoryId: string, onBehalf?: OnBehalfOfCompany): Promise<void>;
  listAddons(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<OfferedAddon[]>;
  putAddon(actor: ActorContext, addonId: string, a: { priceCents?: number; active?: boolean }, onBehalf?: OnBehalfOfCompany): Promise<OfferedAddon>;
  deleteAddon(actor: ActorContext, addonId: string, onBehalf?: OnBehalfOfCompany): Promise<void>;
  verification(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<{ status: CompanyOperationalStatus; history: VerificationRecord[] }>;
  /** Reenvío mientras está pendiente o tras un rechazo; una empresa certificada no reenvía (409). */
  resubmitDocuments(actor: ActorContext, documents: readonly CompanyDocumentUpload[], onBehalf?: OnBehalfOfCompany): Promise<{ status: CompanyOperationalStatus; history: VerificationRecord[] }>;
}

/**
 * Contrato del catálogo para agendar (CP3.3): precios vigentes y bloqueo atómico del cupo. Es el único camino por el
 * que otro módulo toca `cupo.cupos_ocupados` (Anexo B).
 */
export type { BookingQuote, BookingSupply as CatalogBookingSupply } from '../../domain/catalog/repositories/booking-supply.js';

/** Contrato del catálogo para la agenda (CP4.3): los cupos de la empresa. */
export type { CompanySlot, CompanySlots as CatalogCompanySlots, SlotUpdateResult } from '../../domain/catalog/repositories/company-slots.js';

export type { AddonRecord, CategoryInput, CategoryRecord } from '../../domain/catalog/repositories/catalog-admin.js';

/**
 * Catálogo general para la administración (CP6.5, superadmin y operaciones): categorías y servicios adicionales.
 * No se borra lo que está en uso (409 `en_uso`); un nombre repetido es 409. Todo cambio queda en la bitácora.
 */
export interface CatalogAdminService {
  listCategories(actor: ActorContext): Promise<CategoryRecord[]>;
  getCategory(actor: ActorContext, categoryId: string): Promise<CategoryRecord>;
  createCategory(actor: ActorContext, input: CategoryInput): Promise<CategoryRecord>;
  updateCategory(actor: ActorContext, categoryId: string, changes: Partial<CategoryInput>): Promise<CategoryRecord>;
  deleteCategory(actor: ActorContext, categoryId: string): Promise<void>;
  listAddons(actor: ActorContext): Promise<AddonRecord[]>;
  getAddon(actor: ActorContext, addonId: string): Promise<AddonRecord>;
  createAddon(actor: ActorContext, name: string): Promise<AddonRecord>;
  updateAddon(actor: ActorContext, addonId: string, name: string): Promise<AddonRecord>;
  deleteAddon(actor: ActorContext, addonId: string): Promise<void>;
}

/** Contrato del catálogo para la administración (CP6.1, CP6.3): estado operativo y comisión de la empresa. */
export type { BookingPolicy, CompanyOperationalState, CompanyStatusChanges as CatalogCompanyStatus } from '../../domain/catalog/repositories/company-status.js';

/** Contrato del catálogo para el equipo (CP4.2): categorías y horario semanal del personal. */
export type { StaffSkills, StaffSkillsRepository as CatalogStaffSkills, WeeklySlot } from '../../domain/catalog/repositories/staff-skills.js';
export { scheduleProblem } from '../../domain/catalog/repositories/staff-skills.js';

export type { SectorFilter, SectorInput, SectorRecord };

/** Zona de cobertura (BACKEND-3 G2, D-4): texto libre o un sector del catálogo. */
export interface ZoneInput {
  zone?: string;
  province?: string;
  sectorId?: string;
}

/**
 * Catálogo de sectores (BACKEND-3 G2, DEC-08). La lista pública solo trae los activos; el administrador (superadmin y
 * operaciones) los crea, edita, desactiva y borra, siempre con motivo y bitácora. Un sector en uso no se borra (409
 * `has_history`): se desactiva. Un nombre repetido en la misma provincia (normalizado) es 409 `sector_name_taken`.
 */
export interface SectorService {
  listActive(filter: Pick<SectorFilter, 'province' | 'q'>): Promise<SectorRecord[]>;
  list(actor: ActorContext, filter: SectorFilter & { page?: number; limit?: number }): Promise<{ items: SectorRecord[]; page: number; limit: number; total: number }>;
  get(actor: ActorContext, sectorId: string): Promise<SectorRecord>;
  create(actor: ActorContext, input: SectorInput, reason: string): Promise<SectorRecord>;
  update(actor: ActorContext, sectorId: string, changes: Partial<SectorInput> & { active?: boolean }, reason: string): Promise<SectorRecord>;
  delete(actor: ActorContext, sectorId: string, reason: string): Promise<void>;
}

/**
 * Contrato del módulo catalog (D-4): el sector activo de `idSector`, para guardar el texto junto al id en zonas y
 * direcciones. Un sector que no existe o está inactivo → 404 `sector_not_found`.
 */
/** BACKEND-3 G4: ¿existe la empresa? (las rutas del administrador responden 404 si no). */
export type CompanyExists = (companyId: string) => Promise<boolean>;

export type ResolveSector = (sectorId: string, tx?: Transaction) => Promise<{ sectorId: string; name: string; province: string }>;
