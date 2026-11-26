import type { VerificationDocument, VerificationRecord } from '../../domain/administration/repositories/company-verifications.js';
import type { StaffVerificationDocument } from '../../domain/administration/repositories/staff-verifications.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
export type { VerificationDocument, VerificationRecord };
export { COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type VerificationState } from '../../domain/administration/repositories/company-verifications.js';

/** Contrato del módulo administration: abre la verificación `pendiente` de una empresa con sus documentos. */
export type OpenCompanyVerification = (companyId: string, documents: readonly VerificationDocument[], tx: Transaccion) => Promise<string>;

export { STAFF_DOCUMENT_TYPES, type StaffDocumentType, type StaffVerificationDocument } from '../../domain/administration/repositories/staff-verifications.js';

/** Abre una verificación `pendiente` del personal con sus documentos (D-31: cada envío es una fila nueva). */
export type OpenStaffVerification = (staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaccion) => Promise<string>;
/** Historial de verificación del personal, sin las rutas de los documentos. */
export type StaffVerificationHistory = (staffId: string, tx?: Transaccion) => Promise<VerificationRecord[]>;

/** Historial de verificación de una empresa (CP4.1), sin las rutas de los documentos. */
export type CompanyVerificationHistory = (companyId: string, tx?: Transaccion) => Promise<VerificationRecord[]>;
