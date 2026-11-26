import type { Transaccion } from '../../common/unit-of-work.js';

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
  open(input: { bookingId: string; staffId: string; type: IncidentType; description: string | null }, tx: Transaccion): Promise<string>;
  /** Solo las del personal (RS-07). */
  listForStaff(staffId: string, filter: { state?: IncidentState }, page: { limit: number; offset: number }): Promise<{ items: Incident[]; total: number }>;
  getForStaff(staffId: string, incidentId: string, tx?: Transaccion): Promise<Incident | null>;
}
