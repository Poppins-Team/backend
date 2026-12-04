import type { RealtimeSnapshots } from '../../domain/tracking/repositories/tracking-queries.js';
import type { RealtimePublisher } from '../../domain/tracking/ports.js';
import type { EventHandler } from '../audit/contract.js';

/** Eventos de la outbox que cambian lo que ve el canal de la reserva (D-16). */
const RELAYED = new Set([
  'reserva_confirmada', 'personal_asignado', 'recepcion_confirmada', 'personal_en_camino', 'personal_llego', 'servicio_iniciado', 'servicio_completado',
  'reserva_cancelada',
]);
const CLOSED = new Set(['completada', 'cancelada']);

/**
 * Relevo a tiempo real (CP7.2, CP7.3): publica en `reserva:<id>` un evento `estado` (estado de la reserva, último
 * hito, ETA y fecha; nunca montos, documentos ni la dirección) y, al llegar a `completada` o `cancelada`, `cierre`.
 * Publica lo que hay en PostgreSQL al procesar: si el evento se reintenta, publica el estado vigente (idempotente).
 * Si Realtime no responde, lanza y el worker reintenta.
 */
export function createRealtimeRelay(deps: { snapshots: RealtimeSnapshots; publisher: RealtimePublisher }): EventHandler {
  return async (e) => {
    if (e.aggregate !== 'reserva' || !RELAYED.has(e.eventType)) return;
    const s = await deps.snapshots.snapshot(e.aggregateId);
    if (!s) return;
    await deps.publisher.publish(e.aggregateId, {
      event: 'estado',
      payload: { estado_reserva: s.state, evento_seguimiento: s.lastEvent, eta_minutos: s.etaMinutes, fecha: s.at.toISOString() },
    });
    if (CLOSED.has(s.state)) await deps.publisher.publish(e.aggregateId, { event: 'cierre', payload: { estado_reserva: s.state } });
  };
}
