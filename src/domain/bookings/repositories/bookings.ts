import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `estado_reserva` (§7.1). */
export const BOOKING_STATES = ['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada'] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

export interface NewBooking {
  bookingId: string;
  code: string;
  householdId: string;
  companyId: string;
  categoryId: string;
  /** Nombre de la categoría al reservar: se congela como el precio, aunque la categoría se renombre después (M-014). */
  categoryName: string;
  slotId: string;
  /** Dirección congelada (ER §2.2). */
  address: { alias: string | null; street: string; sector: string; city: string; latitude: number | null; longitude: number | null };
  rooms: number | null;
  notes: string | null;
  startsAt: Date;
  /** Precios congelados en centavos (RN-07, D-18). */
  categoryPriceCents: number;
  addons: readonly { addonId: string; name: string; priceCents: number }[];
  addonsSubtotalCents: number;
  subtotalCents: number;
  itbisCents: number;
  totalCents: number;
  /** BACKEND-3 G6 (D-2, M-021): el administrador que la creó a nombre del hogar; null o ausente si la creó el hogar. */
  createdByAdmin?: string | null;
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
  address: { alias: string | null; street: string; sector: string; city: string; latitude: number | null; longitude: number | null };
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
  insert(booking: NewBooking, tx: Transaction): Promise<void>;
  listForHousehold(householdId: string, filter: { state?: BookingState; limit: number; offset: number }): Promise<{ items: BookingSummary[]; total: number }>;
  getForHousehold(householdId: string, bookingId: string, tx?: Transaction): Promise<BookingDetail | null>;
}

/** Lo que el pago necesita de una reserva (CP3.4). */
export interface PayableBooking {
  bookingId: string;
  householdId: string;
  code: string;
  state: BookingState;
  /** Subtotal sin ITBIS: la base de la comisión (DC-2). */
  subtotalCents: number;
  totalCents: number;
  createdAt: Date;
  slotId: string;
}

/**
 * Transiciones de la reserva que dispara el pago (§7.1). Cada una es un `UPDATE` condicionado al estado de origen:
 * devuelve false si la reserva ya no estaba `agendada` (otra transición ganó).
 */
export interface BookingTransitions {
  payable(bookingId: string, tx?: Transaction): Promise<PayableBooking | null>;
  confirmPaid(bookingId: string, tx: Transaction): Promise<boolean>;
  /** Cancela una reserva agendada (`pago_no_aprobado` o `retencion_vencida`) y devuelve su cupo para liberarlo. */
  cancelUnpaid(bookingId: string, reason: string, tx: Transaction): Promise<{ slotId: string } | null>;
  /** Reservas agendadas creadas antes de `createdBefore` (su retención venció). */
  /** `onlyBookingIds`: solo esas reservas (las pruebas no tocan reservas ajenas de la base compartida). */
  expiredHolds(createdBefore: Date, limit: number, onlyBookingIds?: readonly string[]): Promise<{ bookingId: string }[]>;
  /** Cancela si la reserva está en uno de `from`; devuelve su cupo o null si ya no estaba (otra transición ganó). */
  cancelFrom(bookingId: string, from: readonly BookingState[], reason: string, tx: Transaction): Promise<{ slotId: string } | null>;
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
  save(record: IdempotentRecord, tx: Transaction): Promise<void>;
}

/** Limpieza del worker (CP7.2): borra las respuestas guardadas ya vencidas (24 h). Devuelve cuántas. */
export interface IdempotencyPurge {
  purgeExpired(): Promise<number>;
}
