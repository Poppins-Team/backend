import type { VerificationDocument, VerificationRecord } from '../../domain/administration/repositories/company-verifications.js';
import type { StaffVerificationDocument } from '../../domain/administration/repositories/staff-verifications.js';
import type {
  AdminCompanyDetail, AdminCompanyFilter, AdminCompanySummary, AdminStaffVerificationDetail, AdminVerificationFilter, AdminVerificationSummary, CompanyOperationalState, VerificationSubject,
} from '../../domain/administration/repositories/review-queries.js';
import type { Settings, SettingsProvider } from '../../domain/administration/repositories/settings.js';
import type { DeletableEntity } from '../../domain/administration/deletion-policy.js';
import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
/** Qué pasa con las reservas vivas al suspender una empresa (DEC-04); es el mismo texto que guarda el catálogo. */
export type BookingPolicy = 'mantener' | 'cancelar';
export type { CompanyOperationalState, VerificationDocument, VerificationRecord };
export { COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type VerificationState } from '../../domain/administration/repositories/company-verifications.js';

/** Contrato del módulo administration: abre la verificación `pendiente` de una empresa con sus documentos. */
export type OpenCompanyVerification = (companyId: string, documents: readonly VerificationDocument[], tx: Transaction) => Promise<string>;

export type { Settings, SettingsProvider } from '../../domain/administration/repositories/settings.js';
export type { DeletableEntity };

/**
 * Contrato del módulo administration (BACKEND-3 §3.6): lanza 409 `has_history` si el registro tiene historial (los
 * detalles dicen qué tablas y si se desactiva o se suspende). Sin historial no hace nada: el llamador borra.
 */
export type AssertDeletable = (entity: DeletableEntity, id: string, tx?: Transaction) => Promise<void>;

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
/** Cambia los documentos de la verificación pendiente del personal; devuelve las rutas reemplazadas, o null si no hay pendiente. */
export type ReplaceStaffVerificationDocuments = (staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaction) => Promise<string[] | null>;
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
  listCompanies(actor: ActorContext, q: AdminCompanyFilter & { page?: number; limit?: number }): Promise<PageOf<AdminCompanySummary>>;
  getCompany(actor: ActorContext, companyId: string): Promise<AdminCompanyDetail>;
  /** pendiente → certificada; aprueba el envío vigente y activa a los responsables invitados (D-30). */
  certify(actor: ActorContext, companyId: string): Promise<AdminCompanyDetail>;
  /** Rechaza el envío vigente; la empresa sigue pendiente y puede reenviar. */
  reject(actor: ActorContext, companyId: string, observations: string): Promise<AdminCompanyDetail>;
  /**
   * Certificada → suspendida (DEC-04). Con reservas `confirmada`, `en_camino` o `en_ejecucion` y sin `bookingPolicy`, 409
   * `company_has_active_bookings` con la lista; `mantener` deja operar lo creado antes de la suspensión; `cancelar`
   * cancela las confirmadas con reembolso total y avisa a los hogares (las que están en curso siguen).
   */
  suspend(actor: ActorContext, companyId: string, reason: string, bookingPolicy?: BookingPolicy): Promise<AdminCompanyDetail>;
  reactivate(actor: ActorContext, companyId: string): Promise<AdminCompanyDetail>;
  listVerifications(actor: ActorContext, q: AdminVerificationFilter & { page?: number; limit?: number }): Promise<PageOf<AdminVerificationSummary>>;
  getStaffVerification(actor: ActorContext, verificationId: string): Promise<AdminStaffVerificationDetail>;
  approveStaff(actor: ActorContext, verificationId: string): Promise<AdminStaffVerificationDetail>;
  rejectStaff(actor: ActorContext, verificationId: string, observations: string): Promise<AdminStaffVerificationDetail>;
  /** URL firmada de 5 minutos de un documento de verificación; la lectura queda en la bitácora. */
  documentUrl(actor: ActorContext, subject: VerificationSubject, documentId: string): Promise<{ url: string; expiresInSeconds: number }>;
}

/** Duración de la URL firmada de un documento (RS-16). */
export const DOCUMENT_URL_SECONDS = 300;
