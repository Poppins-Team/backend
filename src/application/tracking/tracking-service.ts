import type { TrackingQueries } from '../../domain/tracking/repositories/tracking-queries.js';
import { NoEncontrado } from '../../shared/errors.js';
import type { TrackingService } from './contract.js';

/** Seguimiento del hogar (CP3.5, RF-06). Una reserva ajena es 404 (RS-07). */
export function createTrackingService(deps: { queries: TrackingQueries }): TrackingService {
  return {
    async forHousehold(actor, bookingId) {
      const view = await deps.queries.forHousehold(actor.profileId, bookingId);
      if (!view) throw new NoEncontrado('Reserva no encontrada', 'reserva_no_encontrada');
      return view;
    },
  };
}
