import type { VerificationDocument } from '../../domain/administration/repositories/company-verifications.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
export type { VerificationDocument };
export { COMPANY_DOCUMENT_TYPES, type CompanyDocumentType } from '../../domain/administration/repositories/company-verifications.js';

/** Contrato del módulo administration: abre la verificación `pendiente` de una empresa con sus documentos. */
export type OpenCompanyVerification = (companyId: string, documents: readonly VerificationDocument[], tx: Transaccion) => Promise<string>;
