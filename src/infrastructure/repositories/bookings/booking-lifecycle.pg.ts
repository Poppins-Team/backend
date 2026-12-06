import type { Pool } from 'pg';
import {
  type ActiveBooking, type BookingLifecycle, type ReviewCandidate, type ReviewReason,
} from '../../../domain/bookings/repositories/booking-lifecycle.js';
import type { BookingState } from '../../../domain/bookings/repositories/bookings.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Reservas vivas y su marca de revisión (módulo bookings, §5.3). */
export const MANDATE: Mandate = 'LE';

interface ActiveRow {
  id_reserva: string; codigo_reserva: string; estado_reserva: BookingState; fecha_hora: Date; fecha_creacion: Date; id_personal: string | null;
}

const ACTIVE = "('confirmada', 'en_camino', 'en_ejecucion')"; // = ACTIVE_BOOKING_STATES; literal fijo para el escáner S6.
const toActive = (r: ActiveRow): ActiveBooking => ({
  bookingId: r.id_reserva, code: r.codigo_reserva, state: r.estado_reserva, startsAt: r.fecha_hora, createdAt: r.fecha_creacion, staffId: r.id_personal,
});

export class BookingLifecyclePg extends PgRepository implements BookingLifecycle {
  constructor(pool: Pool) {
    super(pool);
  }

  async activeOfCompany(companyId: string, tx: Transaction): Promise<ActiveBooking[]> {
    const r = await this.query<ActiveRow>(tx,
      `select id_reserva, codigo_reserva, estado_reserva, fecha_hora, fecha_creacion, id_personal from public.reserva
        where id_empresa = $1 and estado_reserva in ${ACTIVE} order by fecha_hora, id_reserva for update`, [companyId]);
    return r.rows.map(toActive);
  }

  async activeOfStaff(staffId: string, tx?: Transaction): Promise<ActiveBooking[]> {
    const r = await this.query<ActiveRow>(tx,
      `select id_reserva, codigo_reserva, estado_reserva, fecha_hora, fecha_creacion, id_personal from public.reserva
        where id_personal = $1 and estado_reserva in ${ACTIVE} order by fecha_hora, id_reserva`, [staffId]);
    return r.rows.map(toActive);
  }

  async reviewCandidates(startingBefore: Date, limit: number): Promise<ReviewCandidate[]> {
    const r = await this.query<ActiveRow & { fecha_confirmacion_recepcion: Date | null; duracion_estimada: number | null }>(undefined,
      `select r.id_reserva, r.codigo_reserva, r.estado_reserva, r.fecha_hora, r.fecha_creacion, r.id_personal,
              r.fecha_confirmacion_recepcion, se.duracion_estimada
         from public.reserva r
         left join public.servicio_empresa se on se.id_empresa = r.id_empresa and se.id_categoria = r.id_categoria
        where r.estado_reserva in ${ACTIVE} and not r.requiere_revision and r.fecha_hora < $1
        order by r.fecha_hora, r.id_reserva limit $2`, [startingBefore, limit]);
    return r.rows.map((x) => ({ ...toActive(x), receptionConfirmedAt: x.fecha_confirmacion_recepcion, estimatedMinutes: x.duracion_estimada }));
  }

  async markForReview(bookingId: string, reason: ReviewReason, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set requiere_revision = true, motivo_revision = $2, fecha_revision = now()
        where id_reserva = $1 and not requiere_revision and estado_reserva in ${ACTIVE}`, [bookingId, reason]);
    return (r.rowCount ?? 0) > 0;
  }
}
