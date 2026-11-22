import type { Transaccion } from '../../common/unit-of-work.js';

/** Enum `estado_reserva` (§7.1). */
export const BOOKING_STATES = ['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada'] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

export interface NewBooking {
  bookingId: string;
  code: string;
  householdId: string;
  companyId: string;
  categoryId: string;
  slotId: string;
  /** Dirección congelada (ER §2.2). */
  address: { alias: string | null; street: string; sector: string; city: string };
  rooms: number | null;
  notes: string | null;
  startsAt: Date;
  /** Precios congelados en centavos (RN-07, D-18). */
  categoryPriceCents: number;
  addons: readonly { addonId: string; priceCents: number }[];
  addonsSubtotalCents: number;
  subtotalCents: number;
  itbisCents: number;
  totalCents: number;
}

export interface BookingSummary {
  bookingId: string;
  code: string;
  state: BookingState;
  companyId: string;
  companyName: string;
  categoryId: string;
  categoryName: string;
  startsAt: Date;
  totalCents: number;
  createdAt: Date;
}

export interface BookingDetail extends BookingSummary {
  slotId: string;
  address: { alias: string | null; street: string; sector: string; city: string };
  rooms: number | null;
  notes: string | null;
  categoryPriceCents: number;
  addons: { addonId: string; name: string; priceCents: number }[];
  addonsSubtotalCents: number;
  subtotalCents: number;
  itbisCents: number;
  cancellationReason: string | null;
}

/** Reservas (módulo bookings, mandato **LE**). Las lecturas del hogar se filtran por `id_usuario` (RS-07). */
export interface Bookings {
  /** Lanza Conflicto `codigo_repetido` si el código ya existe (se reintenta con otro). */
  insert(booking: NewBooking, tx: Transaccion): Promise<void>;
  listForHousehold(householdId: string, filter: { state?: BookingState; limit: number; offset: number }): Promise<{ items: BookingSummary[]; total: number }>;
  getForHousehold(householdId: string, bookingId: string, tx?: Transaccion): Promise<BookingDetail | null>;
}

/** Respuesta guardada para una `Idempotency-Key` (RN-09, RS-20). Vive en `interno.idempotencia` (módulo bookings). */
export interface IdempotentRecord {
  key: string;
  authId: string;
  route: string;
  bodyHash: string;
  status: number;
  response: unknown;
  expiresAt: Date;
}

export interface IdempotencyStore {
  find(key: string, authId: string, route: string): Promise<IdempotentRecord | null>;
  /** Dentro de la transacción del negocio. Lanza Conflicto `idempotencia_en_curso` si otra petición ya la guardó. */
  save(record: IdempotentRecord, tx: Transaccion): Promise<void>;
}
