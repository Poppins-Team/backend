import type { AdminLevel, Role } from '../roles.js';

/**
 * Estado de la cuenta normalizado para el administrador: `invitada` solo existe para responsables. El administrador no
 * tiene estado en la base (su suspensión es el ban de Auth): null.
 */
export type AdminAccountState = 'activa' | 'suspendida' | 'invitada';

export interface AdminAccountSummary {
  role: Role;
  profileId: string;
  firstNames: string;
  lastNames: string;
  email: string;
  state: AdminAccountState | null;
  level: AdminLevel | null;
  companyId: string | null;
  companyName: string | null;
  createdAt: Date;
}

/** Tickets que abrió la cuenta (las disputas de cobro son tickets `cobro_incorrecto`, RF-13). */
export interface AccountTicket {
  ticketId: string;
  code: string;
  type: string;
  priority: string;
  state: string;
  bookingId: string | null;
  createdAt: Date;
}

export interface AccountIncident {
  incidentId: string;
  bookingId: string;
  type: string;
  state: string;
  createdAt: Date;
}

export interface AdminAccountDetail extends AdminAccountSummary {
  phone: string | null;
  /** Reservas como hogar o como personal asignado. */
  bookingCount: number;
  tickets: AccountTicket[];
  /** Solo personal. */
  incidents: AccountIncident[];
}

/** Cuentas vistas por el administrador (módulo identity, mandato **L**, CP6.2). */
export interface AdminAccountQueries {
  list(filter: { role?: Role; state?: AdminAccountState; q?: string }, page: { limit: number; offset: number }): Promise<{ items: AdminAccountSummary[]; total: number }>;
  detail(role: Role, profileId: string): Promise<AdminAccountDetail | null>;
}
