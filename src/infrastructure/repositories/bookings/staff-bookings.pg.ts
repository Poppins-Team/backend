import type { Pool } from 'pg';
import type { BookingState } from '../../../domain/bookings/repositories/bookings.js';
import type {
  StaffAssignmentDetail, StaffAssignmentSummary, StaffBookingLock, StaffBookings,
} from '../../../domain/bookings/repositories/staff-bookings.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import type { FieldCipher } from '../../db/field-cipher.js';
import { toCoordinate } from '../../db/coordinates-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Asignaciones y acciones en campo del personal (módulo bookings, §5.3). Todo lleva `id_personal` (RS-07). */
export const MANDATE: Mandate = 'LE';

/** Contexto del cifrado de `evidencia_reserva.archivo_url` (RS-15). */
export const EVIDENCE_PATH_CONTEXT = 'evidencia_reserva.archivo_url';

const SUMMARY_SELECT = `
  select r.id_reserva, r.codigo_reserva, r.estado_reserva, cu.fecha_hora_inicio, cu.fecha_hora_fin, c.nombre as categoria,
         e.nombre_comercial, r.direccion_sector, r.hora_llegada_real, r.hora_inicio_real
    from public.reserva r
    join public.cupo cu on cu.id_cupo = r.id_cupo
    join public.categoria_servicio c on c.id_categoria = r.id_categoria
    join public.empresa e on e.id_empresa = r.id_empresa`;

interface SummaryRow {
  id_reserva: string; codigo_reserva: string; estado_reserva: BookingState; fecha_hora_inicio: Date; fecha_hora_fin: Date;
  categoria: string; nombre_comercial: string; direccion_sector: string; hora_llegada_real: Date | null; hora_inicio_real: Date | null;
}

const toSummary = (r: SummaryRow): StaffAssignmentSummary => ({
  bookingId: r.id_reserva, code: r.codigo_reserva, state: r.estado_reserva, startsAt: r.fecha_hora_inicio, endsAt: r.fecha_hora_fin,
  categoryName: r.categoria, companyName: r.nombre_comercial, sector: r.direccion_sector,
  arrivedAt: r.hora_llegada_real, startedAt: r.hora_inicio_real,
});

export class StaffBookingsPg extends PgRepository implements StaffBookings {
  constructor(pool: Pool, private readonly cipher: FieldCipher) {
    super(pool);
  }

  async listForStaff(staffId: string, filter: { state?: BookingState }, page: { limit: number; offset: number }): Promise<{ items: StaffAssignmentSummary[]; total: number }> {
    const where = 'where r.id_personal = $1 and ($2::public.estado_reserva is null or r.estado_reserva = $2::public.estado_reserva)';
    const [rows, count] = await Promise.all([
      // Primero lo que viene (las más próximas), después el historial.
      this.query<SummaryRow>(undefined,
        `${SUMMARY_SELECT} ${where} order by cu.fecha_hora_inicio desc, r.id_reserva limit $3 offset $4`,
        [staffId, filter.state ?? null, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.reserva r ${where}`, [staffId, filter.state ?? null]),
    ]);
    return { items: rows.rows.map(toSummary), total: count.rows[0]?.n ?? 0 };
  }

  async getForStaff(staffId: string, bookingId: string, tx?: Transaction): Promise<StaffAssignmentDetail | null> {
    const row = (await this.query<SummaryRow & {
      direccion_alias: string | null; direccion_calle: string; direccion_ciudad: string; direccion_latitud: string | null; direccion_longitud: string | null; cantidad_habitaciones: number | null; notas: string | null;
      fecha_asignacion: Date | null; fecha_confirmacion_recepcion: Date | null; hora_fin_real: Date | null;
      notas_cierre: string | null;
    }>(tx,
      `select r.id_reserva, r.codigo_reserva, r.estado_reserva, cu.fecha_hora_inicio, cu.fecha_hora_fin, c.nombre as categoria,
              e.nombre_comercial, r.direccion_sector, r.direccion_alias, r.direccion_calle, r.direccion_ciudad, r.direccion_latitud, r.direccion_longitud, r.cantidad_habitaciones,
              r.notas, r.fecha_asignacion, r.fecha_confirmacion_recepcion, r.hora_llegada_real, r.hora_inicio_real, r.hora_fin_real, r.notas_cierre
         from public.reserva r
         join public.cupo cu on cu.id_cupo = r.id_cupo
         join public.categoria_servicio c on c.id_categoria = r.id_categoria
         join public.empresa e on e.id_empresa = r.id_empresa
        where r.id_reserva = $2 and r.id_personal = $1`, [staffId, bookingId])).rows[0];
    if (!row) return null;
    const [addons, evidence] = await Promise.all([
      this.query<{ nombre: string }>(tx,
        `select sa.nombre from public.reserva_servicio_adicional rsa join public.servicio_adicional sa using (id_servicio_adicional)
          where rsa.id_reserva = $1 order by sa.nombre`, [bookingId]),
      this.query<{ archivo_url: string }>(tx,
        'select archivo_url from public.evidencia_reserva where id_reserva = $1 order by fecha_creacion, id_evidencia', [bookingId]),
    ]);
    return {
      ...toSummary(row),
      address: { alias: row.direccion_alias, street: row.direccion_calle, sector: row.direccion_sector, city: row.direccion_ciudad, latitude: toCoordinate(row.direccion_latitud), longitude: toCoordinate(row.direccion_longitud) },
      rooms: row.cantidad_habitaciones, notes: row.notas, addons: addons.rows.map((a) => a.nombre),
      assignedAt: row.fecha_asignacion, receptionConfirmedAt: row.fecha_confirmacion_recepcion,
      currentEnd: row.hora_fin_real, closingNotes: row.notas_cierre,
      evidencePaths: evidence.rows.map((x) => this.cipher.decrypt(x.archivo_url, EVIDENCE_PATH_CONTEXT)),
    };
  }

  async lockForStaff(staffId: string, bookingId: string, tx: Transaction): Promise<StaffBookingLock | null> {
    const r = (await this.query<{ estado_reserva: BookingState; fecha_confirmacion_recepcion: Date | null; hora_llegada_real: Date | null }>(tx,
      `select estado_reserva, fecha_confirmacion_recepcion, hora_llegada_real from public.reserva
        where id_reserva = $2 and id_personal = $1 for update`, [staffId, bookingId])).rows[0];
    return r ? { bookingId, state: r.estado_reserva, receptionConfirmedAt: r.fecha_confirmacion_recepcion, arrivedAt: r.hora_llegada_real } : null;
  }

  async hasActiveWork(staffId: string, tx?: Transaction): Promise<boolean> {
    const r = await this.query<{ activa: boolean }>(tx,
      "select exists (select 1 from public.reserva where id_personal = $1 and estado_reserva in ('en_camino', 'en_ejecucion')) as activa", [staffId]);
    return r.rows[0]?.activa === true;
  }

  async confirmReception(bookingId: string, staffId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set fecha_confirmacion_recepcion = now()
        where id_reserva = $1 and id_personal = $2 and estado_reserva = 'confirmada' and fecha_confirmacion_recepcion is null`, [bookingId, staffId]);
    return (r.rowCount ?? 0) > 0;
  }

  async startTrip(bookingId: string, staffId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set estado_reserva = 'en_camino'
        where id_reserva = $1 and id_personal = $2 and estado_reserva = 'confirmada' and fecha_confirmacion_recepcion is not null`, [bookingId, staffId]);
    return (r.rowCount ?? 0) > 0;
  }

  async registerArrival(bookingId: string, staffId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set hora_llegada_real = now()
        where id_reserva = $1 and id_personal = $2 and estado_reserva = 'en_camino' and hora_llegada_real is null`, [bookingId, staffId]);
    return (r.rowCount ?? 0) > 0;
  }

  async startCleaning(bookingId: string, staffId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set estado_reserva = 'en_ejecucion', hora_inicio_real = now()
        where id_reserva = $1 and id_personal = $2 and estado_reserva = 'en_camino' and hora_llegada_real is not null`, [bookingId, staffId]);
    return (r.rowCount ?? 0) > 0;
  }

  async complete(bookingId: string, staffId: string, input: { closingNotes: string | null; evidencePaths: readonly string[] }, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set estado_reserva = 'completada', hora_fin_real = now(), notas_cierre = $3
        where id_reserva = $1 and id_personal = $2 and estado_reserva = 'en_ejecucion'`, [bookingId, staffId, input.closingNotes]);
    if ((r.rowCount ?? 0) === 0) return false;
    for (const path of input.evidencePaths) {
      await this.query(tx, 'insert into public.evidencia_reserva (id_reserva, archivo_url) values ($1, $2)',
        [bookingId, this.cipher.encrypt(path, EVIDENCE_PATH_CONTEXT)]);
    }
    return true;
  }
}
