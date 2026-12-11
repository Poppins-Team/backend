import type { DateRange, SortDirection } from '../../../shared/list-query.js';
import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `tipo_incidencia`. */
export const INCIDENT_TYPES = ['acceso_denegado', 'cliente_ausente', 'condiciones_inseguras', 'dano_material', 'otro'] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

/** Enum `estado_incidencia`. */
export const INCIDENT_STATES = ['abierta', 'en_revision', 'resuelta'] as const;
export type IncidentState = (typeof INCIDENT_STATES)[number];

export interface Incident {
  incidentId: string;
  bookingId: string;
  bookingCode: string;
  type: IncidentType;
  description: string | null;
  state: IncidentState;
  createdAt: Date;
  resolvedAt: Date | null;
}

/** Incidencias que reporta el personal en campo (módulo support, mandato **LE**). */
export interface Incidents {
  /** `createdByAdmin` (BACKEND-3 G7, M-021): el administrador que la registró a nombre del personal. */
  open(input: { bookingId: string; staffId: string; type: IncidentType; description: string | null; createdByAdmin?: string }, tx: Transaction): Promise<string>;
  /** Solo las del personal (RS-07). */
  listForStaff(staffId: string, filter: { state?: IncidentState }, page: { limit: number; offset: number }): Promise<{ items: Incident[]; total: number }>;
  getForStaff(staffId: string, incidentId: string, tx?: Transaction): Promise<Incident | null>;
}

export interface AdminIncidentFilter extends DateRange {
  state?: IncidentState;
  companyId?: string;
  type?: IncidentType;
  sort?: 'createdAt';
  direction?: SortDirection;
}

/** Incidencias atendidas por soporte (módulo support, mandato **LE**, CP6.4). */
export interface AdminIncidents {
  /** Soporte (CP6.4): todas, por estado, con el personal y la empresa. */
  listForAdmin(filter: AdminIncidentFilter, page: { limit: number; offset: number }): Promise<{ items: AdminIncident[]; total: number }>;
  getForAdmin(incidentId: string, tx?: Transaction): Promise<AdminIncident | null>;
  /** Cambia el estado; `resuelta` fija `fecha_resolucion` y otro estado la borra. False si no existe. */
  setState(incidentId: string, state: IncidentState, tx: Transaction): Promise<boolean>;
}

export interface AdminIncident extends Incident {
  staffId: string;
  staffName: string;
  companyId: string;
  companyName: string;
}
