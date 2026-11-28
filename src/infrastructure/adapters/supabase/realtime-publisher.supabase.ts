import { ExternalServiceUnavailable } from '../../../shared/errors.js';
import type { RealtimeEvent, RealtimePublisher } from '../../../domain/tracking/ports.js';
import { fetchWithTimeout } from './client.js';

/**
 * Publica por la API REST de broadcast de Supabase Realtime en el canal **privado** `reserva:<id>` (D-16). Usa la
 * llave service_role, así que no depende de las políticas del canal; los suscriptores sí (M-003).
 */
export class SupabaseRealtimePublisher implements RealtimePublisher {
  private readonly fetch: typeof fetch;

  constructor(
    private readonly urlSupabase: string,
    private readonly serviceRoleKey: string,
    timeoutMs = 5000,
  ) {
    this.fetch = fetchWithTimeout(timeoutMs);
  }

  async publish(bookingId: string, event: RealtimeEvent): Promise<void> {
    let response: Response;
    try {
      response = await this.fetch(`${this.urlSupabase}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [{ topic: `reserva:${bookingId}`, event: event.event, payload: event.payload, private: true }],
        }),
      });
    } catch (e) {
      throw new ExternalServiceUnavailable('Realtime no está disponible', 'realtime_unavailable', e);
    }
    if (!response.ok) {
      throw new ExternalServiceUnavailable('Realtime rechazó la publicación', 'realtime_unavailable', new Error(`HTTP ${response.status}`));
    }
  }
}
