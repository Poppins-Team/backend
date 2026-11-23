import type { ActorContext } from '../../domain/identity/actor.js';
import type { TrackingMilestone, TrackingView } from '../../domain/tracking/repositories/tracking-queries.js';
export type { TrackingMilestone, TrackingView };

/** Contrato de tracking para otros módulos: registrar un hito de seguimiento dentro de su transacción (CP4.4). */
export type { TrackingEvents as RecordTrackingEvents, TrackingEventType } from '../../domain/tracking/repositories/tracking-events.js';

/** Seguimiento de una reserva del hogar (CP3.5, RF-06). */
export interface TrackingService {
  forHousehold(actor: ActorContext, bookingId: string): Promise<TrackingView>;
}
