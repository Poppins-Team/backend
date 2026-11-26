/** Reserva vista en la agenda de la empresa: solo `confirmada` y en curso (`en_camino`, `en_ejecucion`). */
export interface AgendaBooking {
  bookingId: string;
  code: string;
  state: 'confirmada' | 'en_camino' | 'en_ejecucion';
  startsAt: Date;
  categoryName: string;
  sector: string;
  /** Personal asignado; null si falta asignar (CP4.4). */
  staff: { staffId: string; firstNames: string; lastNames: string } | null;
}

export interface AgendaSlot {
  slotId: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  occupied: number;
  bookings: AgendaBooking[];
}

/** Agenda de la empresa (módulo company_operations, mandato **L**): cupos del rango con sus reservas en curso. */
export interface AgendaQueries {
  agenda(companyId: string, range: { from: Date; to: Date }): Promise<AgendaSlot[]>;
}
