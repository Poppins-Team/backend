import type { Transaction } from '../../common/unit-of-work.js';

export interface NewCompany {
  companyId: string;
  legalName: string;
  tradeName: string;
  /** RNC: 9 u 11 dígitos. */
  rnc: string;
  businessEmail: string;
  phone: string;
  fiscalAddress: string;
  description?: string;
  zones: readonly { zone: string; province: string; sectorId?: string | null }[];
}

/** Empresas y zonas (módulo catalog, mandato **LE**). */
export interface Companies {
  /** Crea la empresa `pendiente` con sus zonas. Lanza Conflicto `empresa_duplicada` si el RNC o el correo ya existen. */
  insertPending(company: NewCompany, tx: Transaction): Promise<void>;
}
