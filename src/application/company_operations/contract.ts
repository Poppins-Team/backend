import type { ActorContext } from '../../domain/identity/actor.js';
import type { VerificationRecord } from '../administration/contract.js';
import type { AgendaBooking, AgendaSlot } from '../../domain/company_operations/repositories/agenda-queries.js';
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

export type { AgendaBooking, AgendaSlot } from '../../domain/company_operations/repositories/agenda-queries.js';
export type { CompanySlot };

export type AgendaView = 'dia' | 'semana' | 'mes';

/**
 * Agenda y cupos de la empresa (CP4.3, RF-04, RF-08). La disponibilidad que ve el hogar (CP3.1) sale de los mismos
 * cupos: `capacidad - cupos_ocupados` de los cupos futuros.
 */
export interface ScheduleService {
  listSlots(actor: ActorContext, q: { from?: Date; to?: Date; page?: number; limit?: number }): Promise<{ items: CompanySlot[]; total: number; page: number; limit: number; from: Date; to: Date }>;
  createSlot(actor: ActorContext, slot: { startsAt: Date; endsAt: Date; capacity: number }): Promise<CompanySlot>;
  updateSlot(actor: ActorContext, slotId: string, changes: { startsAt?: Date; endsAt?: Date; capacity?: number }): Promise<CompanySlot>;
  deleteSlot(actor: ActorContext, slotId: string): Promise<void>;
  agenda(actor: ActorContext, q: { from?: Date; to?: Date; view?: AgendaView }): Promise<{ from: Date; to: Date; view: AgendaView; slots: AgendaSlot[]; unassigned: AgendaBooking[] }>;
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
  /** D-31: reenvío mientras no esté verificado; cada envío es una verificación nueva. */
  resubmitStaffDocuments(actor: ActorContext, staffId: string, documents: readonly StaffDocumentUpload[]): Promise<StaffDetail>;
}
