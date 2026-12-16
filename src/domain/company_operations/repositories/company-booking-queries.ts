import type { Transaction } from '../../common/unit-of-work.js';

/**
 * Estados que la empresa ve (CP4.4). BE-008, decisión de Randy del 15-dic-2026: también las `agendada` (aún sin pago), solo para
 * consulta: sin dirección completa, sin pago, sin personal sugerido y sin acciones hasta que se confirmen (RS-18).
 */
export const COMPANY_VISIBLE_STATES = ['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada'] as const;
export type CompanyVisibleState = (typeof COMPANY_VISIBLE_STATES)[number];

export interface CompanyBookingSummary {
  bookingId: string;
  code: string;
  state: CompanyVisibleState;
  startsAt: Date;
  categoryName: string;
  sector: string;
  totalCents: number;
  staff: { staffId: string; firstNames: string; lastNames: string } | null;
  /** DEC-06: marcada por el worker o por una suspensión forzada; el estado no cambia. */
  requiresReview: boolean;
  reviewReason: string | null;
}

/** Filtros del listado de la empresa (DEC-15). `query` busca el código de la reserva o el nombre del cliente. */
export interface CompanyBookingFilter {
  state?: CompanyVisibleState;
  requiresReview?: boolean;
  categoryId?: string;
  staffId?: string;
  query?: string;
  from?: Date;
  to?: Date;
  /** true: solo las que no tienen personal asignado; false: solo las asignadas. */
  unassigned?: boolean;
}

export interface CompanyBookingDetail extends CompanyBookingSummary {
  categoryId: string;
  slot: { slotId: string; startsAt: Date; endsAt: Date };
  address: { alias: string | null; street: string; sector: string; city: string; latitude: number | null; longitude: number | null };
  rooms: number | null;
  notes: string | null;
  breakdown: { categoryPriceCents: number; addons: { name: string; priceCents: number }[]; subtotalCents: number; itbisCents: number; totalCents: number };
  payment: { state: string; chargedCents: number; commissionCents: number; netCents: number; refundedCents: number } | null;
  assignedAt: Date | null;
  receptionConfirmedAt: Date | null;
  /** DC-5: hora de llegada del personal y hora en que confirmó el inicio de la limpieza. */
  arrivedAt: Date | null;
  startedAt: Date | null;
  createdAt: Date;
  enRouteAt: Date | null;
  finishedAt: Date | null;
  cancellationReason: string | null;
}

/** Un personal de la empresa evaluado para una reserva: cada criterio por separado (CP4.4). */
export interface StaffCandidate {
  staffId: string;
  firstNames: string;
  lastNames: string;
  verified: boolean;
  active: boolean;
  available: boolean;
  hasCategory: boolean;
  /** Su horario semanal cubre la franja del cupo. */
  scheduleFits: boolean;
  /** Tiene otra reserva en curso que se solapa con esta. */
  busy: boolean;
}

/** Reservas vistas por la empresa (módulo company_operations, mandato **L**). */
export interface CompanyBookingQueries {
  /** Visibles: `agendada` (BE-008), `confirmada` y posteriores, y las `cancelada` que llegaron a tener un pago aprobado. */
  list(companyId: string, filter: CompanyBookingFilter, page: { limit: number; offset: number }): Promise<{ items: CompanyBookingSummary[]; total: number }>;
  detail(companyId: string, bookingId: string, tx?: Transaction): Promise<CompanyBookingDetail | null>;
  /** Personal de la empresa evaluado para la reserva; con `staffId`, solo ese (vacío si no es de la empresa). */
  candidates(companyId: string, bookingId: string, timeZone: string, staffId?: string, tx?: Transaction): Promise<StaffCandidate[]>;
  /** ¿La reserva es de la empresa? (cualquier estado; para abrir un ticket sobre ella, CP4.5). */
  belongs(companyId: string, bookingId: string): Promise<boolean>;
  /** Serializa las asignaciones de un mismo personal: dos reservas simultáneas no se lo quedan a la vez. */
  lockStaff(staffId: string, tx: Transaction): Promise<void>;
}
