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

/** Lo que se publica en el canal de la reserva (CP7.3): estado y último hito; nunca montos, documentos ni dirección. */
export interface RealtimeSnapshot {
  state: string;
  lastEvent: string | null;
  etaMinutes: number | null;
  at: Date;
}

/** Lectura para el relevo a tiempo real (módulo tracking, mandato **L**, CP7.2). Null si la reserva no existe. */
export interface RealtimeSnapshots {
  snapshot(bookingId: string): Promise<RealtimeSnapshot | null>;
}
