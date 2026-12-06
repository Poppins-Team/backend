import type { SortDirection } from '../../../shared/list-query.js';
import type { BookingState } from './bookings.js';

/** CO-4: lo que el administrador ve en el listado de reservas. */
export interface AdminBookingSummary {
  bookingId: string;
  code: string;
  state: BookingState;
  startsAt: Date;
  createdAt: Date;
  companyId: string;
  companyName: string;
  categoryName: string;
  sector: string;
  totalCents: number;
  /** DEC-06: marcada por el worker o por una suspensión forzada; el estado no cambia. */
  requiresReview: boolean;
  reviewReason: string | null;
}

export interface AdminBookingFilter {
  state?: BookingState;
  companyId?: string;
  from?: Date;
  to?: Date;
  /** Código de la reserva, exacto (sin mayúsculas). */
  code?: string;
  categoryId?: string;
  staffId?: string;
  householdId?: string;
  /** DEC-06: true, solo las marcadas para revisión; false, solo las que no. */
  requiresReview?: boolean;
  sort?: 'startsAt' | 'createdAt' | 'total';
  direction?: SortDirection;
}

/** Detalle de una reserva para el administrador (CO-4). Sin tokens de la pasarela ni datos de tarjeta (RS-15). */
export interface AdminBookingDetail extends AdminBookingSummary {
  householdId: string;
  /** La calle y la ciudad solo las entrega el caso de uso a superadmin, operaciones y soporte (RS-18). */
  address: { alias: string | null; street: string; sector: string; city: string; latitude: number | null; longitude: number | null };
  rooms: number | null;
  notes: string | null;
  cancellationReason: string | null;
  breakdown: { categoryPriceCents: number; addons: { name: string; priceCents: number }[]; subtotalCents: number; itbisCents: number; totalCents: number };
  payment: {
    state: 'pendiente' | 'aprobado' | 'rechazado' | 'reembolsado';
    methodType: 'tarjeta_credito' | 'tarjeta_debito' | 'transferencia';
    chargedCents: number;
    commissionCents: number;
    netCents: number;
    refundedCents: number;
    settlementState: 'por_liquidar' | 'liquidada';
    reference: string | null;
    transactionDate: Date | null;
    attempts: { reference: string; result: string; reason: string | null; at: Date }[];
  } | null;
  staff: { staffId: string; firstNames: string; lastNames: string; assignedAt: Date | null; receptionConfirmedAt: Date | null } | null;
  arrivedAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  milestones: { event: string; etaMinutes: number | null; at: Date }[];
  incidents: { incidentId: string; type: string; state: string; createdAt: Date }[];
  tickets: { ticketId: string; code: string; type: string; priority: string; state: string; createdAt: Date }[];
}

/** Consulta de reservas para la administración (módulo bookings, mandato **L**: solo lectura). */
export interface AdminBookingQueries {
  list(filter: AdminBookingFilter, page: { limit: number; offset: number }): Promise<{ items: AdminBookingSummary[]; total: number }>;
  get(bookingId: string): Promise<AdminBookingDetail | null>;
}
