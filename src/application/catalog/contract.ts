import type { NewCompany } from '../../domain/catalog/repositories/companies.js';
import type {
  AddonView, CategoryView, CompanyCard, CompanyProfile, CompanySort, FeaturedCompany, ReviewView, SlotView,
} from '../../domain/catalog/repositories/comparison-queries.js';
import type {
  CompanyOperationalStatus, CompanyProfileAdmin, CompanyProfileChanges, CompanyZone, OfferedAddon, OfferedService, ServiceChanges,
} from '../../domain/catalog/repositories/company-admin.js';
import type { AddonRecord, CategoryInput, CategoryRecord } from '../../domain/catalog/repositories/catalog-admin.js';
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
  CompanyOperationalStatus, CompanyProfileChanges, CompanyZone, OfferedAddon, OfferedService,
} from '../../domain/catalog/repositories/company-admin.js';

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
 */
export interface CompanyManagementService {
  getProfile(actor: ActorContext): Promise<CompanyProfileView>;
  updateProfile(actor: ActorContext, changes: CompanyProfileChanges): Promise<CompanyProfileView>;
  setLogo(actor: ActorContext, content: Buffer): Promise<CompanyProfileView>;
  listZones(actor: ActorContext): Promise<CompanyZone[]>;
  addZone(actor: ActorContext, zone: { zone: string; province: string }): Promise<CompanyZone>;
  updateZone(actor: ActorContext, zoneId: string, changes: { zone?: string; province?: string }): Promise<CompanyZone>;
  deleteZone(actor: ActorContext, zoneId: string): Promise<void>;
  listServices(actor: ActorContext): Promise<OfferedService[]>;
  putService(actor: ActorContext, categoryId: string, s: ServiceChanges): Promise<OfferedService>;
  deleteService(actor: ActorContext, categoryId: string): Promise<void>;
  listAddons(actor: ActorContext): Promise<OfferedAddon[]>;
  putAddon(actor: ActorContext, addonId: string, a: { priceCents?: number; active?: boolean }): Promise<OfferedAddon>;
  deleteAddon(actor: ActorContext, addonId: string): Promise<void>;
  verification(actor: ActorContext): Promise<{ status: CompanyOperationalStatus; history: VerificationRecord[] }>;
  /** Reenvío mientras está pendiente o tras un rechazo; una empresa certificada no reenvía (409). */
  resubmitDocuments(actor: ActorContext, documents: readonly CompanyDocumentUpload[]): Promise<{ status: CompanyOperationalStatus; history: VerificationRecord[] }>;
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
