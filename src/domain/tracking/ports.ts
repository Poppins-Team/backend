/**
 * Evento que el worker publica en el canal privado `reserva:<id_reserva>` (D-16). Nunca lleva montos, documentos
 * ni la dirección completa. La posición del personal no pasa por aquí: viaja directo por Realtime (RN-13).
 */
export interface RealtimeEvent {
  event: 'estado' | 'cierre';
  payload: Record<string, string | number | boolean | null>;
}

/** Puerto `RealtimePublisher` (§5.4). Lanza `ExternalServiceUnavailable` si Realtime no responde. */
export interface RealtimePublisher {
  publish(bookingId: string, event: RealtimeEvent): Promise<void>;
}

export interface Coordinate {
  lat: number;
  lng: number;
}

/** Puerto `MapsService` (§5.4, D-15). En esta orden: adaptador falso por distancia en línea recta. */
export interface MapsService {
  estimateMinutes(origin: Coordinate, destination: Coordinate): Promise<number>;
}
