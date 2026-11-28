import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `evento_seguimiento`. La ubicación nunca se guarda (RN-13): solo hitos y ETA. */
export type TrackingEventType = 'asignado' | 'recepcion_confirmada' | 'en_camino' | 'llegada' | 'inicio_limpieza' | 'fin_limpieza' | 'completada';

/** Hitos del seguimiento (módulo tracking, mandato **LE** sobre `seguimiento`). */
export interface TrackingEvents {
  record(event: { bookingId: string; staffId: string; type: TrackingEventType; etaMinutes?: number }, tx: Transaction): Promise<void>;
}
