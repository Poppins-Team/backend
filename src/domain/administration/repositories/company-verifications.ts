import type { Transaccion } from '../../common/unit-of-work.js';

/** Tipos de documento de la empresa (enum `tipo_documento_verificacion`). */
export const COMPANY_DOCUMENT_TYPES = ['rnc', 'poliza', 'representante_legal'] as const;
export type CompanyDocumentType = (typeof COMPANY_DOCUMENT_TYPES)[number];

export interface VerificationDocument {
  type: CompanyDocumentType;
  /** Ruta en el bucket privado; el repositorio la guarda cifrada (RS-15). */
  storagePath: string;
}

/** Verificaciones de empresa (módulo administration, mandato **LE**). */
export interface CompanyVerifications {
  /** Abre una verificación `pendiente` con sus documentos. Devuelve su id. */
  open(companyId: string, documents: readonly VerificationDocument[], tx: Transaccion): Promise<string>;
}
