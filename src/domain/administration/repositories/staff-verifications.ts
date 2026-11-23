import type { Transaccion } from '../../common/unit-of-work.js';
import type { VerificationRecord } from './company-verifications.js';

/** Documentos del personal (enum `tipo_documento_verificacion`, D-31). */
export const STAFF_DOCUMENT_TYPES = ['cedula', 'antecedentes_penales'] as const;
export type StaffDocumentType = (typeof STAFF_DOCUMENT_TYPES)[number];

export interface StaffVerificationDocument {
  type: StaffDocumentType;
  /** Ruta en el bucket privado; el repositorio la guarda cifrada (RS-15). */
  storagePath: string;
}

/** Verificaciones del personal (módulo administration, mandato **LE**). Cada envío es una fila nueva (D-31). */
export interface StaffVerifications {
  open(staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaccion): Promise<string>;
  history(staffId: string, tx?: Transaccion): Promise<VerificationRecord[]>;
}
