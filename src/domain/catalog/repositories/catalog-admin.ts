import type { Transaction } from '../../common/unit-of-work.js';

export interface CategoryRecord {
  categoryId: string;
  name: string;
  description: string | null;
  referencePriceCents: number | null;
  referenceDurationMinutes: number | null;
  /** Código estable en minúsculas (M-013): lo usa el front como llave; no cambia después de crear la categoría. */
  code: string;
  active: boolean;
  order: number;
  createdAt: Date;
}

export interface CategoryInput {
  name: string;
  /** Solo al crear: el código no se edita. */
  code?: string;
  active?: boolean;
  order?: number;
  description?: string | null;
  referencePriceCents?: number | null;
  referenceDurationMinutes?: number | null;
}

export interface AddonRecord {
  addonId: string;
  name: string;
}

export type CatalogDeleteResult = 'deleted' | 'not_found' | 'in_use';

/**
 * Catálogo general (módulo catalog, mandato **LE**, CP6.5): categorías y servicios adicionales. No se borra lo que está
 * en uso: una categoría ofrecida por una empresa, reservada o asignada a un personal; un adicional ofrecido o reservado.
 * Un nombre repetido lo rechaza el UNIQUE de la base (409).
 */
export interface CatalogAdmin {
  listCategories(): Promise<CategoryRecord[]>;
  getCategory(categoryId: string, tx?: Transaction): Promise<CategoryRecord | null>;
  createCategory(input: CategoryInput, tx: Transaction): Promise<string>;
  /** False si no existe. */
  updateCategory(categoryId: string, changes: Partial<CategoryInput>, tx: Transaction): Promise<boolean>;
  deleteCategory(categoryId: string, tx: Transaction): Promise<CatalogDeleteResult>;
  listAddons(): Promise<AddonRecord[]>;
  getAddon(addonId: string, tx?: Transaction): Promise<AddonRecord | null>;
  createAddon(name: string, tx: Transaction): Promise<string>;
  updateAddon(addonId: string, name: string, tx: Transaction): Promise<boolean>;
  deleteAddon(addonId: string, tx: Transaction): Promise<CatalogDeleteResult>;
}
