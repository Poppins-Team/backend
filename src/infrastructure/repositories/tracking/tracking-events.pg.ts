import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { TrackingEvents, TrackingEventType } from '../../../domain/tracking/repositories/tracking-events.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Hitos de seguimiento (módulo tracking, §5.3). Solo hitos y ETA: nunca la posición (RN-13). */
export const MANDATO: Mandato = 'LE';

export class TrackingEventsPg extends RepositorioPg implements TrackingEvents {
  constructor(pool: Pool) {
    super(pool);
  }

  async record(event: { bookingId: string; staffId: string; type: TrackingEventType; etaMinutes?: number }, tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      `insert into public.seguimiento (id_reserva, id_personal, evento_seguimiento, eta_minutos)
       values ($1, $2, $3::public.evento_seguimiento, $4)`, [event.bookingId, event.staffId, event.type, event.etaMinutes ?? null]);
  }
}
