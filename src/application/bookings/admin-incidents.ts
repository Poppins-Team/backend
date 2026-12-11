import type { AdminBookingQueries } from '../../domain/bookings/repositories/admin-booking-queries.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import type { AdminIncident } from '../support/contract.js';
import type { AdminIncidentService, FieldOperationsService } from './contract.js';

export interface AdminIncidentDeps {
  queries: Pick<AdminBookingQueries, 'get'>;
  fieldOperations: Pick<FieldOperationsService, 'reportIncident'>;
  /** La incidencia como la ve soporte (lo arma la composición con el repositorio de support). */
  incidentView: (incidentId: string) => Promise<AdminIncident | null>;
}

/**
 * BACKEND-3 G7: el administrador registra una incidencia a nombre del personal asignado a la reserva, con el mismo caso
 * de uso del personal (§3.1): solo en camino o durante el servicio (409 `incident_not_allowed`).
 */
export function createAdminIncidentService(deps: AdminIncidentDeps): AdminIncidentService {
  return {
    async create(actor, input, reason) {
      const booking = await deps.queries.get(input.bookingId);
      if (!booking) throw new NotFound('Reserva no encontrada', 'booking_not_found');
      if (!booking.staff) throw new Conflict('La reserva no tiene personal asignado', 'staff_not_assigned');
      const incident = await deps.fieldOperations.reportIncident(
        actor, input.bookingId, { type: input.type, description: input.description }, { profileId: booking.staff.staffId, reason });
      const view = await deps.incidentView(incident.incidentId);
      if (!view) throw new NotFound('Incidencia no encontrada', 'incident_not_found');
      return view;
    },
  };
}
