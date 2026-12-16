import type { ActorContext } from '../../domain/identity/actor.js';
import type { VerificationRecord } from '../administration/contract.js';
import type { ScheduleBooking, ScheduleSlot } from '../../domain/company_operations/repositories/agenda-queries.js';
import type { CompanyMetrics, CompanyPayment, CompanyReview } from '../../domain/company_operations/repositories/company-insights.js';
import type {
  CompanyBookingDetail, CompanyBookingFilter, CompanyBookingSummary,
} from '../../domain/company_operations/repositories/company-booking-queries.js';
import type { CompanyProfileView, CompanySlot, OnBehalfOfCompany, WeeklySlot } from '../catalog/contract.js';
import type {
  AdminAccountDetail, CredentialChanges, Manager, OwnProfileChanges, StaffAvailability, StaffMember,
} from '../identity/contract.js';
export type { Manager, StaffAvailability, VerificationRecord, WeeklySlot };

/** Personal visto por su empresa (CP4.2). `assignable`: verificado, activo y disponible (CP4.4 solo sugiere a estos). */
export interface StaffView extends Omit<StaffMember, 'photoPath'> {
  photoUrl: string | null;
  assignable: boolean;
}

export interface StaffDetail extends StaffView {
  categoryIds: string[];
  schedule: WeeklySlot[];
  verifications: VerificationRecord[];
}

export interface PersonInput {
  firstNames: string;
  lastNames: string;
  email: string;
  /** D-1: solo el administrador invita sin contraseña; la persona la fija con el correo de recuperación. */
  password?: string;
  /** Sin consentimiento no hay cuenta (RN-14). */
  policyVersion: string;
}

export interface NewStaffInput extends PersonInput {
  zoneId: string;
  categoryIds: readonly string[];
  schedule: readonly WeeklySlot[];
}

export interface StaffUpdate {
  firstNames?: string;
  lastNames?: string;
  zoneId?: string;
  availability?: StaffAvailability;
  categoryIds?: readonly string[];
  schedule?: readonly WeeklySlot[];
}

/** Documento del personal subido por la empresa (D-31). */
export interface StaffDocumentUpload {
  type: string;
  content: Buffer;
}

export type { ScheduleBooking as AgendaBooking, ScheduleSlot as AgendaSlot } from '../../domain/company_operations/repositories/agenda-queries.js';
export type { CompanySlot };

export type ScheduleView = 'dia' | 'semana' | 'mes';

export type { CompanyMetrics, CompanyPayment, CompanyReview } from '../../domain/company_operations/repositories/company-insights.js';

/**
 * Métricas, pagos y reseñas de la empresa (CP4.5). Las vistas cruzadas son de solo lectura; reportar una reseña es
 * el único cambio (módulo reviews).
 */
export interface CompanyInsightsService {
  metrics(actor: ActorContext, q: { from?: Date; to?: Date }): Promise<{ from: Date; to: Date; toleranceMinutes: number; metrics: CompanyMetrics }>;
  /** Las mismas métricas en CSV (UTF-8, separado por comas). */
  metricsCsv(actor: ActorContext, q: { from?: Date; to?: Date }): Promise<string>;
  payments(actor: ActorContext, q: { settlementState?: 'por_liquidar' | 'liquidada'; query?: string; from?: Date; to?: Date; page?: number; limit?: number }): Promise<{ items: CompanyPayment[]; summary: { pendingNetCents: number }; total: number; page: number; limit: number }>;
  reviews(actor: ActorContext, q: { ratings?: number[]; sort?: 'fecha' | 'calificacion'; direction?: 'asc' | 'desc'; page?: number; limit?: number }): Promise<{ items: CompanyReview[]; summary: { average: number; total: number; byStars: Record<1 | 2 | 3 | 4 | 5, number> }; total: number; page: number; limit: number }>;
  reportReview(actor: ActorContext, reviewId: string, reason?: string): Promise<void>;
}

export type {
  CompanyBookingDetail, CompanyBookingFilter, CompanyBookingSummary, CompanyVisibleState, StaffCandidate,
} from '../../domain/company_operations/repositories/company-booking-queries.js';
export { COMPANY_VISIBLE_STATES } from '../../domain/company_operations/repositories/company-booking-queries.js';

/** Detalle para la empresa: la dirección completa solo desde `confirmada` (RS-18) y el personal sugerido. */
export interface CompanyBookingView extends Omit<CompanyBookingDetail, 'address'> {
  address: { alias: string | null; street: string | null; sector: string; city: string | null; latitude: number | null; longitude: number | null };
  /** Verificado, activo, disponible, con la categoría, horario compatible y sin otra reserva que se solape. */
  suggestedStaff: { staffId: string; firstNames: string; lastNames: string }[];
}

/**
 * Reservas de la empresa (CP4.4, RF-08, D-29): solo las confirmadas y posteriores; sin aceptar ni rechazar. La
 * empresa asigna, reasigna (tras la confirmación de recepción) y cancela por falta de personal (reembolso del 100 %).
 */
export interface CompanyBookingService {
  list(actor: ActorContext, q: CompanyBookingFilter & { page?: number; limit?: number }): Promise<{ items: CompanyBookingSummary[]; total: number; page: number; limit: number }>;
  /** BACKEND-3 G6: el administrador consulta, asigna y reasigna con `onBehalf` (la empresa de la reserva y el motivo). */
  get(actor: ActorContext, bookingId: string, onBehalf?: OnBehalfOfCompany): Promise<CompanyBookingView>;
  assign(actor: ActorContext, bookingId: string, staffId: string, onBehalf?: OnBehalfOfCompany): Promise<CompanyBookingView>;
  reassign(actor: ActorContext, bookingId: string, staffId: string, reason: string, onBehalf?: OnBehalfOfCompany): Promise<CompanyBookingView>;
  cancel(actor: ActorContext, bookingId: string, reason: string): Promise<CompanyBookingView>;
}

/**
 * Agenda y cupos de la empresa (CP4.3, RF-04, RF-08). La disponibilidad que ve el hogar (CP3.1) sale de los mismos
 * cupos: `capacidad - cupos_ocupados` de los cupos futuros.
 */
export interface ScheduleService {
  /** BACKEND-3 G4: el administrador usa los mismos casos de uso de cupos con `onBehalf` (bitácora en la misma transacción). */
  listSlots(actor: ActorContext, q: { from?: Date; to?: Date; page?: number; limit?: number }, onBehalf?: OnBehalfOfCompany): Promise<{ items: CompanySlot[]; total: number; page: number; limit: number; from: Date; to: Date }>;
  /** `warning` (DEC-16): la capacidad supera al personal asignable de esa franja; avisa, no bloquea. */
  createSlot(actor: ActorContext, slot: { startsAt: Date; endsAt: Date; capacity: number }, onBehalf?: OnBehalfOfCompany): Promise<CompanySlot & { warning?: 'capacity_exceeds_staff' }>;
  updateSlot(actor: ActorContext, slotId: string, changes: { startsAt?: Date; endsAt?: Date; capacity?: number }, onBehalf?: OnBehalfOfCompany): Promise<CompanySlot & { warning?: 'capacity_exceeds_staff' }>;
  deleteSlot(actor: ActorContext, slotId: string, onBehalf?: OnBehalfOfCompany): Promise<void>;
  schedule(actor: ActorContext, q: { from?: Date; to?: Date; view?: ScheduleView }): Promise<{ from: Date; to: Date; view: ScheduleView; slots: ScheduleSlot[]; unassigned: ScheduleBooking[] }>;
}

/**
 * Equipo de la empresa (CP4.2): responsables invitados y personal con su zona, categorías, horario y verificación.
 * Las cuentas pasan por el servicio de cuentas con la jerarquía de §6.2; lo de otra empresa es 404 (RS-07).
 */
export interface TeamService {
  /** BACKEND-3 G4: el administrador lista e invita responsables con `onBehalf`; su invitación va sin contraseña (D-1). */
  listManagers(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<Manager[]>;
  inviteManager(actor: ActorContext, input: PersonInput, onBehalf?: OnBehalfOfCompany): Promise<Manager & { passwordSetupSent?: boolean }>;
  /** BACKEND-3 G5: el administrador lista, crea, lee y edita al personal con `onBehalf` (bitácora en la misma transacción). */
  listStaff(actor: ActorContext, onBehalf?: OnBehalfOfCompany): Promise<StaffView[]>;
  /**
   * D-31: la empresa adjunta la cédula y los antecedentes al crear al personal; queda `pendiente` de verificación.
   * BACKEND-3 G5: el administrador lo crea sin contraseña (D-1) y sin documentos; los sube después con el reenvío.
   */
  createStaff(actor: ActorContext, input: NewStaffInput, documents: readonly StaffDocumentUpload[], onBehalf?: OnBehalfOfCompany): Promise<StaffDetail & { passwordSetupSent?: boolean }>;
  getStaff(actor: ActorContext, staffId: string, onBehalf?: OnBehalfOfCompany): Promise<StaffDetail>;
  /** BACKEND-3 G5: con `onBehalf`, una zona de otra empresa es 409 `staff_company_change` (no se cambia de empresa). */
  updateStaff(actor: ActorContext, staffId: string, changes: StaffUpdate, onBehalf?: OnBehalfOfCompany): Promise<StaffDetail>;
  editStaffCredentials(actor: ActorContext, staffId: string, changes: CredentialChanges): Promise<void>;
  suspendStaff(actor: ActorContext, staffId: string): Promise<void>;
  reactivateStaff(actor: ActorContext, staffId: string): Promise<void>;
  removeStaff(actor: ActorContext, staffId: string): Promise<{ outcome: 'deleted' | 'anonymized' }>;
  /** B5.2: reemplaza la foto del personal (JPG o PNG, reducida a 800 px, sin metadatos) y borra la anterior. */
  setStaffPhoto(actor: ActorContext, staffId: string, content: Buffer | undefined, onBehalf?: OnBehalfOfCompany): Promise<StaffDetail>;
  /** D-31: reenvío mientras no esté verificado; cada envío es una verificación nueva. */
  resubmitStaffDocuments(actor: ActorContext, staffId: string, documents: readonly StaffDocumentUpload[], onBehalf?: OnBehalfOfCompany): Promise<StaffDetail>;
  /** CO-2: el personal cambia su propia disponibilidad; 409 si tiene una reserva en camino o en ejecución. */
  updateOwnAvailability(actor: ActorContext, availability: StaffAvailability): Promise<StaffDetail>;
}

/** BACKEND-3 G4.1: alta asistida de una empresa con su responsable principal (D-1: sin contraseña). */
export interface AdminNewCompany {
  legalName: string;
  tradeName: string;
  /** 9 u 11 dígitos. */
  rnc: string;
  businessEmail: string;
  phone: string;
  fiscalAddress: string;
  description?: string;
  /** Zonas de cobertura por sector del catálogo (D-4). */
  sectorIds: readonly string[];
  manager: { firstNames: string; lastNames: string; email: string; phone?: string; policyVersion: string };
}

/**
 * BACKEND-3 G4: empresas y responsables desde /admin. El alta va por el servicio de cuentas (D-1) con la empresa nueva
 * en la misma transacción; lo demás usa los casos de uso de la empresa con `onBehalf`, que da `onBehalf` tras comprobar
 * que la empresa existe (404 `company_not_found`).
 */
export interface AdminCompaniesService {
  create(actor: ActorContext, input: AdminNewCompany, reason: string): Promise<{ profile: CompanyProfileView; managerId: string; passwordSetupSent: boolean }>;
  /** La empresa a cuyo nombre actúa el administrador; `reason` vacío en una lectura. */
  onBehalf(companyId: string, reason?: string): Promise<OnBehalfOfCompany>;
  /** BACKEND-3 G5: la empresa del personal (la de su zona), para `/admin/personal/{id}`; 404 `staff_not_found` si no existe. */
  staffOnBehalf(staffId: string, reason?: string): Promise<OnBehalfOfCompany>;
  /** Nombres, apellidos y teléfono de un responsable (G4.8); suspender, reactivar y borrar siguen por /admin/cuentas. */
  updateManager(actor: ActorContext, managerId: string, changes: OwnProfileChanges, reason: string): Promise<AdminAccountDetail>;
}
