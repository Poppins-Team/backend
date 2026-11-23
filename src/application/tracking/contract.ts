import type { ActorContext } from '../../domain/identity/actor.js';
import type { TrackingMilestone, TrackingView } from '../../domain/tracking/repositories/tracking-queries.js';
export type { TrackingMilestone, TrackingView };

/** Seguimiento de una reserva del hogar (CP3.5, RF-06). */
export interface TrackingService {
  forHousehold(actor: ActorContext, bookingId: string): Promise<TrackingView>;
}
