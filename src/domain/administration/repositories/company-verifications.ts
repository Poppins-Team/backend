import type { Transaccion } from '../../common/unit-of-work.js';

/** Tipos de documento de la empresa (enum `tipo_documento_verificacion`). */
export const COMPANY_DOCUMENT_TYPES = ['rnc', 'poliza', 'representante_legal'] as const;
export type CompanyDocumentType = (typeof COMPANY_DOCUMENT_TYPES)[number];

export interface VerificationDocument {
  type: CompanyDocumentType;
  /** Ruta en el bucket privado; el repositorio la guarda cifrada (RS-15). */
  storagePath: string;
}

/** Enum `estado_verificacion`. */
export type VerificationState = 'pendiente' | 'aprobada' | 'rechazada';

/** Un envío de verificación con su decisión. Nunca incluye las rutas de los documentos (dato Restringido, RS-15). */
export interface VerificationRecord {
  verificationId: string;
  state: VerificationState;
  observations: string | null;
  submittedAt: Date;
  decidedAt: Date | null;
  documentTypes: string[];
}

/** Verificaciones de empresa (módulo administration, mandato **LE**). */
export interface CompanyVerifications {
  /** Abre una verificación `pendiente` con sus documentos. Devuelve su id. */
  open(companyId: string, documents: readonly VerificationDocument[], tx: Transaccion): Promise<string>;
  /** Historial de envíos, del más reciente al más antiguo. */
  history(companyId: string, tx?: Transaccion): Promise<VerificationRecord[]>;
}
