import type { Transaction } from '../../common/unit-of-work.js';

/** Precios vigentes para agendar (RN-07): salen de `servicio_empresa` y `empresa_servicio_adicional`. */
export interface BookingQuote {
  categoryName: string;
  /** La categoría se desactivó (M-013): no se puede reservar. */
  categoryActive: boolean;
  /** La empresa pausó esta oferta (M-015). */
  servicePaused: boolean;
  categoryPriceCents: number;
  durationMinutes: number;
  addons: { addonId: string; name: string; priceCents: number }[];
  /** Adicionales pedidos que la empresa ofrece pero tiene pausados. */
  pausedAddonIds: string[];
  /** Adicionales pedidos que la empresa no ofrece. */
  missingAddonIds: string[];
}

/**
 * Lo que el módulo bookings necesita del catálogo para agendar (módulo catalog):
 * - `quote` (lectura): null si la empresa no está certificada o no ofrece la categoría;
 * - `occupySlot` / `releaseSlot` (**LE** sobre `cupo`): el único lugar que cambia `cupos_ocupados` (Anexo B).
 */
export interface BookingSupply {
  quote(companyId: string, categoryId: string, addonIds: readonly string[], tx?: Transaction): Promise<BookingQuote | null>;
  /** Inicio del cupo si es de la empresa, futuro y con lugar: lectura sin bloqueo, antes de la transacción. */
  slotStart(slotId: string, companyId: string): Promise<Date | null>;
  /** BACKEND-3 G6 (D-2): la empresa dueña del cupo, o null si no existe. El administrador agenda sin indicar la empresa. */
  slotCompany(slotId: string): Promise<string | null>;
  /**
   * Bloqueo atómico (RN-10): `+1` solo si el cupo es de la empresa, futuro, con capacidad y sigue empezando en
   * `startsAt`. Va al final de la transacción para retener la fila lo menos posible (DEF-82-01). false si no se pudo
   * (lleno, pasado, ajeno o con el horario cambiado).
   */
  occupySlot(slotId: string, companyId: string, startsAt: Date, tx: Transaction): Promise<boolean>;
  /** `-1` (nunca baja de 0). */
  releaseSlot(slotId: string, tx: Transaction): Promise<void>;
}
