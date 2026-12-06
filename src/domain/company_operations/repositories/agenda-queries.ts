/** Reserva vista en la agenda de la empresa: solo `confirmada` y en curso (`en_camino`, `en_ejecucion`). */
export interface ScheduleBooking {
  bookingId: string;
  code: string;
  state: 'confirmada' | 'en_camino' | 'en_ejecucion';
  startsAt: Date;
  categoryName: string;
  sector: string;
  /** Personal asignado; null si falta asignar (CP4.4). */
  staff: { staffId: string; firstNames: string; lastNames: string } | null;
}

export interface ScheduleSlot {
  slotId: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  occupied: number;
  bookings: ScheduleBooking[];
}

/** Agenda de la empresa (módulo company_operations, mandato **L**): cupos del rango con sus reservas en curso. */
export interface ScheduleQueries {
  schedule(companyId: string, range: { from: Date; to: Date }): Promise<ScheduleSlot[]>;
  /** DEC-16: personal verificado, activo y disponible cuyo horario semanal cubre la franja (hora local, mismo día). */
  assignableStaff(companyId: string, startsAt: Date, endsAt: Date): Promise<number>;
}
