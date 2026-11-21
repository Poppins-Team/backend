import { ServicioExternoNoDisponible } from '../../../compartido/errores.js';
import type { EventoTiempoReal, PublicadorTiempoReal } from '../../../dominio/seguimiento/puertos.js';
import { fetchConLimite } from './cliente.js';

/**
 * Publica por la API REST de broadcast de Supabase Realtime en el canal **privado** `reserva:<id>` (D-16). Usa la
 * llave service_role, así que no depende de las políticas del canal; los suscriptores sí (M-003).
 */
export class PublicadorTiempoRealSupabase implements PublicadorTiempoReal {
  private readonly fetch: typeof fetch;

  constructor(
    private readonly urlSupabase: string,
    private readonly llaveServiceRole: string,
    limiteMs = 5000,
  ) {
    this.fetch = fetchConLimite(limiteMs);
  }

  async publicar(idReserva: string, evento: EventoTiempoReal): Promise<void> {
    let respuesta: Response;
    try {
      respuesta = await this.fetch(`${this.urlSupabase}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: {
          apikey: this.llaveServiceRole,
          Authorization: `Bearer ${this.llaveServiceRole}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [{ topic: `reserva:${idReserva}`, event: evento.evento, payload: evento.carga, private: true }],
        }),
      });
    } catch (e) {
      throw new ServicioExternoNoDisponible('Realtime no está disponible', 'realtime_no_disponible', e);
    }
    if (!respuesta.ok) {
      throw new ServicioExternoNoDisponible('Realtime rechazó la publicación', 'realtime_no_disponible', new Error(`HTTP ${respuesta.status}`));
    }
  }
}
