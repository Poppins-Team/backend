import type { NewCompany } from '../../domain/catalog/repositories/companies.js';
import type {
  AddonView, CategoryView, CompanyCard, CompanyProfile, CompanySort, ReviewView, SlotView,
} from '../../domain/catalog/repositories/comparison-queries.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
export type { NewCompany };

/** Contrato del módulo catalog: alta de una empresa `pendiente` con sus zonas (D-30), dentro de la transacción dada. */
export type RegisterPendingCompany = (company: NewCompany, tx: Transaccion) => Promise<void>;

export type { AddonView, CategoryView, CompanyCard, CompanyProfile, CompanySort, ReviewView, SlotView } from '../../domain/catalog/repositories/comparison-queries.js';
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
  /** RF-03. 404 si no existe o no está certificada. Incluye una página de reseñas visibles. */
  companyProfile(companyId: string, reviews: { page?: number; limit?: number }): Promise<{ profile: CompanyProfile; reviews: Page<ReviewView> }>;
  /** 404 si la empresa no está certificada o no ofrece la categoría. */
  freeSlots(companyId: string, categoryId: string, from?: Date, to?: Date): Promise<SlotView[]>;
}

/**
 * Contrato del catálogo para agendar (CP3.3): precios vigentes y bloqueo atómico del cupo. Es el único camino por el
 * que otro módulo toca `cupo.cupos_ocupados` (Anexo B).
 */
export type { BookingQuote, BookingSupply as CatalogBookingSupply } from '../../domain/catalog/repositories/booking-supply.js';
