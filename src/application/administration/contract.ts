import type { VerificationDocument, VerificationRecord } from '../../domain/administration/repositories/company-verifications.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
export type { VerificationDocument, VerificationRecord };
export { COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type VerificationState } from '../../domain/administration/repositories/company-verifications.js';

/** Contrato del módulo administration: abre la verificación `pendiente` de una empresa con sus documentos. */
export type OpenCompanyVerification = (companyId: string, documents: readonly VerificationDocument[], tx: Transaccion) => Promise<string>;

/** Historial de verificación de una empresa (CP4.1), sin las rutas de los documentos. */
export type CompanyVerificationHistory = (companyId: string, tx?: Transaccion) => Promise<VerificationRecord[]>;
