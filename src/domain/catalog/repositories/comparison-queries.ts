/**
 * Consultas del catálogo y de la comparación de empresas (CP3.1, RF-02, RF-03). Mandato **L**: solo lectura.
 * Montos en centavos (D-18). Solo aparecen empresas `certificada` (§7.2).
 */

export interface CategoryView {
  categoryId: string;
  name: string;
  description: string | null;
  code: string;
  referencePriceCents: number | null;
  referenceDurationMinutes: number | null;
}

export interface AddonView {
  addonId: string;
  name: string;
}

/** D-37: órdenes permitidos (lista blanca). */
export const COMPANY_SORTS = ['recomendado', 'precio', 'calificacion'] as const;
export type CompanySort = (typeof COMPANY_SORTS)[number];

export interface CompareCompaniesQuery {
  householdId: string;
  categoryId: string;
  /** Dirección del hogar: su sector o ciudad decide la cobertura (D-36). */
  addressId: string;
  /** Rango en que se buscan cupos libres. */
  from: Date;
  to: Date;
  maxPriceCents?: number;
  /** 0 a 5. */
  minRating?: number;
  onlyAvailable: boolean;
  sort: CompanySort;
  limit: number;
  offset: number;
}

export interface CompanyCard {
  companyId: string;
  tradeName: string;
  description: string | null;
  logoUrl: string | null;
  /** Precio de la categoría pedida en esta empresa. */
  priceCents: number;
  durationMinutes: number;
  rating: number;
  reviewCount: number;
  /** Tiene al menos un cupo libre que empieza dentro de [from, to). */
  hasAvailability: boolean;
  /** Primer cupo libre futuro (en cualquier fecha), o null. */
  nextSlotAt: Date | null;
}

export interface CompanyProfile {
  companyId: string;
  tradeName: string;
  description: string | null;
  logoUrl: string | null;
  rating: number;
  reviewCount: number;
  services: { categoryId: string; categoryName: string; description: string | null; priceCents: number; durationMinutes: number }[];
  addons: { addonId: string; name: string; priceCents: number }[];
  zones: { zone: string; province: string }[];
  /** Reseñas visibles por calificación: claves '1' a '5', siempre presentes. */
  ratingDistribution: Record<'1' | '2' | '3' | '4' | '5', number>;
}

export interface ReviewView {
  reviewId: string;
  rating: number;
  comment: string | null;
  tags: string[];
  createdAt: Date;
}

export interface SlotView {
  slotId: string;
  startsAt: Date;
  endsAt: Date;
  freeCapacity: number;
}

/** Empresa destacada de la pantalla de inicio del hogar (CO-3, DC-15). */
export interface FeaturedCompany {
  companyId: string;
  tradeName: string;
  description: string | null;
  logoUrl: string | null;
  rating: number;
  reviewCount: number;
  /** El precio más bajo entre los servicios que ofrece. */
  fromPriceCents: number;
}

export interface ComparisonQueries {
  categories(): Promise<CategoryView[]>;
  addons(): Promise<AddonView[]>;
  /** null si la dirección no existe o no es del hogar (RS-07 → 404). */
  compareCompanies(q: CompareCompaniesQuery): Promise<{ items: CompanyCard[]; total: number } | null>;
  /** DC-15: hasta `limit` empresas certificadas con algún servicio, por calificación y total de reseñas. */
  featuredCompanies(limit: number): Promise<FeaturedCompany[]>;
  /** null si la empresa no existe o no está certificada. */
  companyProfile(companyId: string): Promise<CompanyProfile | null>;
  /** Reseñas `visible` de la empresa, más recientes primero. */
  companyReviews(companyId: string, limit: number, offset: number): Promise<{ items: ReviewView[]; total: number }>;
  /** Cupos futuros con capacidad libre en [from, to). null si la empresa no está certificada o no ofrece la categoría. */
  freeSlots(companyId: string, categoryId: string, from: Date, to: Date): Promise<SlotView[] | null>;
}
