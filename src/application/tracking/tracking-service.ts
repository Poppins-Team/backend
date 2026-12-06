import type { TrackingQueries } from '../../domain/tracking/repositories/tracking-queries.js';
import type { FileStorage } from '../../domain/common/file-storage.js';
import { NotFound } from '../../shared/errors.js';
import type { TrackingService } from './contract.js';

/** Seguimiento del hogar (CP3.5, RF-06). Una reserva ajena es 404 (RS-07). */
export function createTrackingService(deps: { queries: TrackingQueries; storage?: Pick<FileStorage, 'signedUrl'> }): TrackingService {
  return {
    async forHousehold(actor, bookingId) {
      const view = await deps.queries.forHousehold(actor.profileId, bookingId);
      if (!view) throw new NotFound('Reserva no encontrada', 'booking_not_found');
      // B5.2: la foto es una ruta del bucket privado `perfiles`; al cliente se le entrega una URL firmada (RS-16).
      if (view.staff?.photoUrl && deps.storage) return { ...view, staff: { ...view.staff, photoUrl: await deps.storage.signedUrl('perfiles', view.staff.photoUrl) } };
      return view;
    },
  };
}
