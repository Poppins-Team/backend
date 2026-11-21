/**
 * Evento que el worker publica en el canal privado `reserva:<id_reserva>` (D-16). Nunca lleva montos, documentos
 * ni la dirección completa. La posición del personal no pasa por aquí: viaja directo por Realtime (RN-13).
 */
export interface EventoTiempoReal {
  evento: 'estado' | 'cierre';
  carga: Record<string, string | number | boolean | null>;
}

/** Puerto `PublicadorTiempoReal` (§5.4). Lanza `ServicioExternoNoDisponible` si Realtime no responde. */
export interface PublicadorTiempoReal {
  publicar(idReserva: string, evento: EventoTiempoReal): Promise<void>;
}

export interface Coordenada {
  lat: number;
  lng: number;
}

/** Puerto `ServicioMapas` (§5.4, D-15). En esta orden: adaptador falso por distancia en línea recta. */
export interface ServicioMapas {
  estimarMinutos(origen: Coordenada, destino: Coordenada): Promise<number>;
}
