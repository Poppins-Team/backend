import type { Transaction } from '../../common/unit-of-work.js';

export interface CompanySlot {
  slotId: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  occupied: number;
  /** Reservas que referencian el cupo (cualquier estado): con alguna no se borra ni se mueve de horario. */
  bookings: number;
}

export type SlotUpdateResult = CompanySlot | 'not_found' | 'past' | 'below_occupied' | 'has_bookings' | 'duplicate';

/**
 * Cupos de la empresa (módulo catalog, mandato **LE** sobre `cupo`). Franjas libres (RF-04): sin dos cupos de la
 * misma empresa en la misma franja exacta. `cupos_ocupados` solo lo cambia el bloqueo atómico de las reservas.
 */
export interface CompanySlots {
  list(companyId: string, range: { from: Date; to: Date }, page: { limit: number; offset: number }): Promise<{ items: CompanySlot[]; total: number }>;
  get(companyId: string, slotId: string, tx?: Transaction): Promise<CompanySlot | null>;
  /** `duplicate` si la empresa ya tiene un cupo en esa franja exacta. */
  create(companyId: string, slot: { startsAt: Date; endsAt: Date; capacity: number }, tx: Transaction): Promise<CompanySlot | 'duplicate'>;
  /** Reglas: un cupo pasado no se edita; la capacidad no baja de los ocupados; con reservas no cambia de horario. */
  update(companyId: string, slotId: string, changes: { startsAt?: Date; endsAt?: Date; capacity?: number }, now: Date, tx: Transaction): Promise<SlotUpdateResult>;
  delete(companyId: string, slotId: string, tx: Transaction): Promise<'deleted' | 'not_found' | 'has_bookings'>;
}
