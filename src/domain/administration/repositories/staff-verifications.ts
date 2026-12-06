import type { Transaction } from '../../common/unit-of-work.js';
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
  open(staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaction): Promise<string>;
  /**
   * B5.4 (M-019): con una verificación pendiente, el reenvío no abre otra: cambia los documentos de esa misma. Devuelve las
   * rutas descifradas de los documentos reemplazados (para borrarlas del almacén) o null si no hay verificación pendiente.
   */
  replacePendingDocuments(staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaction): Promise<string[] | null>;
  history(staffId: string, tx?: Transaction): Promise<VerificationRecord[]>;
  /** Bloquea un envío para decidirlo. `latest`: si es el envío más reciente de ese personal. Null si no existe. */
  lockForDecision(verificationId: string, tx: Transaction): Promise<{ staffId: string; state: VerificationRecord['state']; latest: boolean } | null>;
  /** Decide un envío `pendiente` (administrador, fecha y observaciones). False si ya estaba decidido. */
  decide(verificationId: string, decision: 'aprobada' | 'rechazada', adminId: string, observations: string | null, tx: Transaction): Promise<boolean>;
  /** Ruta descifrada de un documento del personal, o null si no existe. */
  documentPath(documentId: string): Promise<string | null>;
}
