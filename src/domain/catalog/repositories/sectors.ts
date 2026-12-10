import type { Transaction } from '../../common/unit-of-work.js';

/** Un sector del catálogo global (BACKEND-3 G2, DEC-08). */
export interface SectorRecord {
  sectorId: string;
  name: string;
  province: string;
  active: boolean;
  createdAt: Date;
}

export interface SectorFilter {
  province?: string;
  /** Búsqueda por nombre, sin mayúsculas ni acentos. */
  q?: string;
  /** Sin valor: todos (solo el administrador). */
  active?: boolean;
}

export interface SectorInput {
  name: string;
  province: string;
}

/**
 * Sectores (módulo catalog, mandato **LE**). Un nombre repetido en la misma provincia es `duplicate`: se compara
 * normalizado (minúsculas, sin acentos, sin prefijo de tipo de zona, B5.6), además del índice único de M-022.
 */
export interface Sectors {
  list(filter: SectorFilter, page?: { limit: number; offset: number }): Promise<{ items: SectorRecord[]; total: number }>;
  get(sectorId: string, tx?: Transaction): Promise<SectorRecord | null>;
  create(input: SectorInput, tx: Transaction): Promise<{ kind: 'created'; sectorId: string } | { kind: 'duplicate' }>;
  update(sectorId: string, changes: Partial<SectorInput> & { active?: boolean }, tx: Transaction): Promise<'updated' | 'not_found' | 'duplicate'>;
  delete(sectorId: string, tx: Transaction): Promise<boolean>;
}
