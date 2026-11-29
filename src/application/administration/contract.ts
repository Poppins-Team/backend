import type { VerificationDocument, VerificationRecord } from '../../domain/administration/repositories/company-verifications.js';
import type { StaffVerificationDocument } from '../../domain/administration/repositories/staff-verifications.js';
import type {
  AdminCompanyDetail, AdminCompanySummary, AdminStaffVerificationDetail, AdminVerificationSummary, CompanyOperationalState, VerificationSubject,
} from '../../domain/administration/repositories/review-queries.js';
import type { VerificationState } from '../../domain/administration/repositories/company-verifications.js';
import type { Settings, SettingsProvider } from '../../domain/administration/repositories/settings.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
export type { CompanyOperationalState, VerificationDocument, VerificationRecord };
export { COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type VerificationState } from '../../domain/administration/repositories/company-verifications.js';

/** Contrato del módulo administration: abre la verificación `pendiente` de una empresa con sus documentos. */
export type OpenCompanyVerification = (companyId: string, documents: readonly VerificationDocument[], tx: Transaction) => Promise<string>;

export type { Settings, SettingsProvider } from '../../domain/administration/repositories/settings.js';

/** CO-5: lo que el backoffice ve de los parámetros generales. */
export interface SettingsView extends Omit<Settings, 'slaHours'> {
  slaHours: { alta: number | null; media: number | null; baja: number | null };
  /** Último cambio de cualquier parámetro; null si nunca se guardó. */
  updatedAt: Date | null;
}

/** CO-5: cambios parciales; un SLA en null quita el SLA de esa prioridad. */
export interface SettingsChanges {
  defaultCommission?: number;
  itbisRate?: number;
  confirmedCancellationPenalty?: number;
  enRouteCancellationPenalty?: number;
  punctualityToleranceMinutes?: number;
  slaHours?: { alta?: number | null; media?: number | null; baja?: number | null };
}

/** Parámetros generales (DC-9): los casos de uso leen `current()`; el backoffice ve y edita. */
export interface SettingsService extends SettingsProvider {
  /** Cualquier nivel de administrador. */
  view(actor: ActorContext): Promise<SettingsView>;
  /** Solo superadmin. Cada cambio queda en la bitácora con el valor anterior y el nuevo. */
  update(actor: ActorContext, changes: SettingsChanges): Promise<SettingsView>;
}

export { STAFF_DOCUMENT_TYPES, type StaffDocumentType, type StaffVerificationDocument } from '../../domain/administration/repositories/staff-verifications.js';

/** Abre una verificación `pendiente` del personal con sus documentos (D-31: cada envío es una fila nueva). */
export type OpenStaffVerification = (staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaction) => Promise<string>;
/** Historial de verificación del personal, sin las rutas de los documentos. */
export type StaffVerificationHistory = (staffId: string, tx?: Transaction) => Promise<VerificationRecord[]>;

/** Historial de verificación de una empresa (CP4.1), sin las rutas de los documentos. */
export type CompanyVerificationHistory = (companyId: string, tx?: Transaction) => Promise<VerificationRecord[]>;

export type {
  AdminCompanyDetail, AdminCompanySummary, AdminStaffVerificationDetail, AdminVerificationSummary, DocumentRef, VerificationSubject,
} from '../../domain/administration/repositories/review-queries.js';

export interface PageOf<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

/**
 * Certificación de empresas y verificación de personal (CP6.1, RF-12, §6.4). Cada decisión y cada lectura de un
 * documento deja una fila en la bitácora con el administrador (RS-15/16, RS-21).
 */
export interface CertificationService {
  listCompanies(actor: ActorContext, q: { state?: CompanyOperationalState; page?: number; limit?: number }): Promise<PageOf<AdminCompanySummary>>;
  getCompany(actor: ActorContext, companyId: string): Promise<AdminCompanyDetail>;
  /** pendiente → certificada; aprueba el envío vigente y activa a los responsables invitados (D-30). */
  certify(actor: ActorContext, companyId: string): Promise<AdminCompanyDetail>;
  /** Rechaza el envío vigente; la empresa sigue pendiente y puede reenviar. */
  reject(actor: ActorContext, companyId: string, observations: string): Promise<AdminCompanyDetail>;
  suspend(actor: ActorContext, companyId: string, reason: string): Promise<AdminCompanyDetail>;
  reactivate(actor: ActorContext, companyId: string): Promise<AdminCompanyDetail>;
  listVerifications(actor: ActorContext, q: { subject?: VerificationSubject; state?: VerificationState; page?: number; limit?: number }): Promise<PageOf<AdminVerificationSummary>>;
  getStaffVerification(actor: ActorContext, verificationId: string): Promise<AdminStaffVerificationDetail>;
  approveStaff(actor: ActorContext, verificationId: string): Promise<AdminStaffVerificationDetail>;
  rejectStaff(actor: ActorContext, verificationId: string, observations: string): Promise<AdminStaffVerificationDetail>;
  /** URL firmada de 5 minutos de un documento de verificación; la lectura queda en la bitácora. */
  documentUrl(actor: ActorContext, subject: VerificationSubject, documentId: string): Promise<{ url: string; expiresInSeconds: number }>;
}

/** Duración de la URL firmada de un documento (RS-16). */
export const DOCUMENT_URL_SECONDS = 300;
