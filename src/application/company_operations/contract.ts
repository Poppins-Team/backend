import type { ActorContext } from '../../domain/identity/actor.js';
import type { VerificationRecord } from '../administration/contract.js';
import type { ScheduleBooking, ScheduleSlot } from '../../domain/company_operations/repositories/agenda-queries.js';
import type { CompanyMetrics, CompanyPayment, CompanyReview } from '../../domain/company_operations/repositories/company-insights.js';
import type {
  CompanyBookingDetail, CompanyBookingFilter, CompanyBookingSummary,
} from '../../domain/company_operations/repositories/company-booking-queries.js';
import type { CompanySlot, WeeklySlot } from '../catalog/contract.js';
import type { CredentialChanges, Manager, StaffAvailability, StaffMember } from '../identity/contract.js';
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
  password: string;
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
  payments(actor: ActorContext, q: { settlementState?: 'por_liquidar' | 'liquidada'; page?: number; limit?: number }): Promise<{ items: CompanyPayment[]; total: number; page: number; limit: number }>;
  reviews(actor: ActorContext, q: { page?: number; limit?: number }): Promise<{ items: CompanyReview[]; total: number; page: number; limit: number }>;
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
  get(actor: ActorContext, bookingId: string): Promise<CompanyBookingView>;
  assign(actor: ActorContext, bookingId: string, staffId: string): Promise<CompanyBookingView>;
  reassign(actor: ActorContext, bookingId: string, staffId: string, reason: string): Promise<CompanyBookingView>;
  cancel(actor: ActorContext, bookingId: string, reason: string): Promise<CompanyBookingView>;
}

/**
 * Agenda y cupos de la empresa (CP4.3, RF-04, RF-08). La disponibilidad que ve el hogar (CP3.1) sale de los mismos
 * cupos: `capacidad - cupos_ocupados` de los cupos futuros.
 */
export interface ScheduleService {
  listSlots(actor: ActorContext, q: { from?: Date; to?: Date; page?: number; limit?: number }): Promise<{ items: CompanySlot[]; total: number; page: number; limit: number; from: Date; to: Date }>;
  /** `warning` (DEC-16): la capacidad supera al personal asignable de esa franja; avisa, no bloquea. */
  createSlot(actor: ActorContext, slot: { startsAt: Date; endsAt: Date; capacity: number }): Promise<CompanySlot & { warning?: 'capacity_exceeds_staff' }>;
  updateSlot(actor: ActorContext, slotId: string, changes: { startsAt?: Date; endsAt?: Date; capacity?: number }): Promise<CompanySlot & { warning?: 'capacity_exceeds_staff' }>;
  deleteSlot(actor: ActorContext, slotId: string): Promise<void>;
  schedule(actor: ActorContext, q: { from?: Date; to?: Date; view?: ScheduleView }): Promise<{ from: Date; to: Date; view: ScheduleView; slots: ScheduleSlot[]; unassigned: ScheduleBooking[] }>;
}

/**
 * Equipo de la empresa (CP4.2): responsables invitados y personal con su zona, categorías, horario y verificación.
 * Las cuentas pasan por el servicio de cuentas con la jerarquía de §6.2; lo de otra empresa es 404 (RS-07).
 */
export interface TeamService {
  listManagers(actor: ActorContext): Promise<Manager[]>;
  inviteManager(actor: ActorContext, input: PersonInput): Promise<Manager>;
  listStaff(actor: ActorContext): Promise<StaffView[]>;
  /** D-31: la empresa adjunta la cédula y los antecedentes al crear al personal; queda `pendiente` de verificación. */
  createStaff(actor: ActorContext, input: NewStaffInput, documents: readonly StaffDocumentUpload[]): Promise<StaffDetail>;
  getStaff(actor: ActorContext, staffId: string): Promise<StaffDetail>;
  updateStaff(actor: ActorContext, staffId: string, changes: StaffUpdate): Promise<StaffDetail>;
  editStaffCredentials(actor: ActorContext, staffId: string, changes: CredentialChanges): Promise<void>;
  suspendStaff(actor: ActorContext, staffId: string): Promise<void>;
  reactivateStaff(actor: ActorContext, staffId: string): Promise<void>;
  removeStaff(actor: ActorContext, staffId: string): Promise<{ outcome: 'deleted' | 'anonymized' }>;
  /** B5.2: reemplaza la foto del personal (JPG o PNG, reducida a 800 px, sin metadatos) y borra la anterior. */
  setStaffPhoto(actor: ActorContext, staffId: string, content: Buffer | undefined): Promise<StaffDetail>;
  /** D-31: reenvío mientras no esté verificado; cada envío es una verificación nueva. */
  resubmitStaffDocuments(actor: ActorContext, staffId: string, documents: readonly StaffDocumentUpload[]): Promise<StaffDetail>;
  /** CO-2: el personal cambia su propia disponibilidad; 409 si tiene una reserva en camino o en ejecución. */
  updateOwnAvailability(actor: ActorContext, availability: StaffAvailability): Promise<StaffDetail>;
}
