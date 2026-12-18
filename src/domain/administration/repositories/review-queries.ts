import type { DateRange, SortDirection } from '../../../shared/list-query.js';
import type { VerificationRecord, VerificationState } from './company-verifications.js';

/** Enum `estado_operativo_empresa`, tal como lo ve la administración (A6: sin importar el dominio de catalog). */
export type CompanyOperationalState = 'pendiente' | 'certificada' | 'suspendida';

export interface AdminCompanySummary {
  companyId: string;
  legalName: string;
  tradeName: string;
  rnc: string;
  state: CompanyOperationalState;
  certifiedAt: Date | null;
  createdAt: Date;
  /** El envío más reciente sigue pendiente de decisión. */
  pendingVerification: boolean;
  rating: number;
  reviewCount: number;
  staffCount: number;
  /** Porcentaje propio de la empresa; null = comisión general. */
  commissionRate: number | null;
}

/** Un documento de un envío: solo su id y su tipo (la ruta se pide aparte con URL firmada y bitácora, RS-15/16). */
export interface DocumentRef {
  documentId: string;
  type: string;
}

export interface VerificationWithDocuments extends VerificationRecord {
  documents: DocumentRef[];
}

export interface AdminCompanyDetail extends AdminCompanySummary {
  businessEmail: string;
  phone: string;
  fiscalAddress: string;
  description: string | null;
  zones: { zoneId: string; zone: string; province: string }[];
  managers: { managerId: string; firstNames: string; lastNames: string; email: string; accountStatus: string }[];
  staffCount: number;
  verifications: VerificationWithDocuments[];
  /** BACKEND-3 G7 (adenda): solo en el detalle (`getCompany`); el número de cuenta se enmascara antes de salir de la API. */
  bank?: string | null;
  accountNumber?: string | null;
  logoUrl?: string | null;
}

export type VerificationSubject = 'empresa' | 'personal';

export interface AdminVerificationSummary {
  subject: VerificationSubject;
  verificationId: string;
  /** id_empresa o id_personal. */
  subjectId: string;
  subjectName: string;
  companyId: string;
  companyName: string;
  state: VerificationState;
  submittedAt: Date;
  decidedAt: Date | null;
  /** Tipos de documentos del envío (BACKEND-3 BE-003). */
  documentTypes: string[];
}

export interface AdminStaffVerificationDetail {
  verificationId: string;
  state: VerificationState;
  observations: string | null;
  submittedAt: Date;
  decidedAt: Date | null;
  /** Si es el envío vigente (el más reciente) del personal. */
  latest: boolean;
  staff: { staffId: string; firstNames: string; lastNames: string; email: string; verificationStatus: string; accountStatus: string };
  company: { companyId: string; tradeName: string; state: CompanyOperationalState };
  documents: DocumentRef[];
  history: VerificationRecord[];
}

export interface AdminCompanyFilter extends DateRange {
  state?: CompanyOperationalState;
  /** Texto en nombre comercial, razón social, RNC o correo empresarial. */
  q?: string;
  sort?: 'createdAt' | 'tradeName' | 'rating';
  direction?: SortDirection;
}

export interface AdminVerificationFilter extends DateRange {
  subject?: VerificationSubject;
  state?: VerificationState;
  companyId?: string;
  /** Texto en el nombre del sujeto (la empresa o la persona). */
  q?: string;
  sort?: 'submittedAt';
  direction?: SortDirection;
}

/** Consultas de certificación y verificación para el administrador (módulo administration, mandato **L**, CP6.1). */
export interface AdminReviewQueries {
  listCompanies(filter: AdminCompanyFilter, page: { limit: number; offset: number }): Promise<{ items: AdminCompanySummary[]; total: number }>;
  companyDetail(companyId: string): Promise<AdminCompanyDetail | null>;
  listVerifications(filter: AdminVerificationFilter, page: { limit: number; offset: number }): Promise<{ items: AdminVerificationSummary[]; total: number }>;
  staffVerification(verificationId: string): Promise<AdminStaffVerificationDetail | null>;
}
