import type { Transaccion } from '../../common/unit-of-work.js';

/** Precios vigentes para agendar (RN-07): salen de `servicio_empresa` y `empresa_servicio_adicional`. */
export interface BookingQuote {
  categoryPriceCents: number;
  durationMinutes: number;
  addons: { addonId: string; name: string; priceCents: number }[];
  /** Adicionales pedidos que la empresa no ofrece. */
  missingAddonIds: string[];
}

/**
 * Lo que el módulo bookings necesita del catálogo para agendar (módulo catalog):
 * - `quote` (lectura): null si la empresa no está certificada o no ofrece la categoría;
 * - `occupySlot` / `releaseSlot` (**LE** sobre `cupo`): el único lugar que cambia `cupos_ocupados` (Anexo B).
 */
export interface BookingSupply {
  quote(companyId: string, categoryId: string, addonIds: readonly string[], tx?: Transaccion): Promise<BookingQuote | null>;
  /** Inicio del cupo si es de la empresa, futuro y con lugar: lectura sin bloqueo, antes de la transacción. */
  slotStart(slotId: string, companyId: string): Promise<Date | null>;
  /**
   * Bloqueo atómico (RN-10): `+1` solo si el cupo es de la empresa, futuro, con capacidad y sigue empezando en
   * `startsAt`. Va al final de la transacción para retener la fila lo menos posible (DEF-82-01). false si no se pudo
   * (lleno, pasado, ajeno o con el horario cambiado).
   */
  occupySlot(slotId: string, companyId: string, startsAt: Date, tx: Transaccion): Promise<boolean>;
  /** `-1` (nunca baja de 0). */
  releaseSlot(slotId: string, tx: Transaccion): Promise<void>;
}
