export interface TrackingMilestone {
  /** Enum `evento_seguimiento` (asignado, recepcion_confirmada, en_camino, llegada, …). */
  event: string;
  etaMinutes: number | null;
  at: Date;
}

export interface TrackingView {
  bookingId: string;
  state: string;
  milestones: TrackingMilestone[];
  /** Personal asignado: solo nombre y foto, nunca su documento (RS-15). Null hasta que se asigne. */
  staff: { firstNames: string; lastNames: string; photoUrl: string | null } | null;
  company: { name: string; phone: string };
}

/** Lecturas del seguimiento (módulo tracking, mandato **L**). Null si la reserva no existe o no es del hogar. */
export interface TrackingQueries {
  forHousehold(householdId: string, bookingId: string): Promise<TrackingView | null>;
}
