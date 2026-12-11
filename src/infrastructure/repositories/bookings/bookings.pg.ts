import type { Pool } from 'pg';
import type {
  BookingDetail, BookingState, BookingSummary, Bookings, BookingTransitions, NewBooking, PayableBooking,
} from '../../../domain/bookings/repositories/bookings.js';
import type { AdminBookingChanges, AdminBookingLock } from '../../../domain/bookings/repositories/admin-bookings.js';
import type { CompanyBookingLock, CompanyBookingTransitions } from '../../../domain/bookings/repositories/company-bookings.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import { Conflict } from '../../../shared/errors.js';
import type { Mandate } from '../../../shared/mandate.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { toCoordinate } from '../../db/coordinates-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Reservas y sus adicionales (módulo bookings, §5.3). Las lecturas del hogar llevan `id_usuario` (RS-07). */
export const MANDATE: Mandate = 'LE';

interface Row {
  id_reserva: string;
  codigo_reserva: string;
  estado_reserva: BookingState;
  id_empresa: string;
  nombre_comercial: string;
  id_categoria: string;
  categoria: string;
  fecha_hora: Date;
  precio_total: string;
  fecha_creacion: Date;
}

interface DetailRow extends Row {
  id_cupo: string;
  direccion_alias: string | null;
  direccion_calle: string;
  direccion_sector: string;
  direccion_ciudad: string;
  direccion_latitud: string | null;
  direccion_longitud: string | null;
  cantidad_habitaciones: number | null;
  notas: string | null;
  precio_categoria: string;
  subtotal_adicionales: string;
  subtotal: string;
  itbis: string;
  motivo_cancelacion: string | null;
}

const SUMMARY = `r.id_reserva, r.codigo_reserva, r.estado_reserva, r.id_empresa, e.nombre_comercial, r.id_categoria,
  r.categoria_nombre as categoria, r.fecha_hora, r.precio_total, r.fecha_creacion`;
const FROM = `from public.reserva r
  join public.empresa e on e.id_empresa = r.id_empresa
  join public.categoria_servicio c on c.id_categoria = r.id_categoria`;

const toSummary = (r: Row): BookingSummary => ({
  bookingId: r.id_reserva, code: r.codigo_reserva, state: r.estado_reserva, companyId: r.id_empresa, companyName: r.nombre_comercial,
  categoryId: r.id_categoria, categoryName: r.categoria, startsAt: r.fecha_hora, totalCents: numericToCents(r.precio_total), createdAt: r.fecha_creacion,
});

export class BookingsPg extends PgRepository implements Bookings, BookingTransitions, CompanyBookingTransitions, AdminBookingChanges {
  async lockForCompany(companyId: string, bookingId: string, tx: Transaction): Promise<CompanyBookingLock | null> {
    const r = (await this.query<{ estado_reserva: BookingState; id_personal: string | null; fecha_confirmacion_recepcion: Date | null; id_cupo: string; fecha_creacion: Date }>(tx,
      `select estado_reserva, id_personal, fecha_confirmacion_recepcion, id_cupo, fecha_creacion from public.reserva
        where id_reserva = $2 and id_empresa = $1 for update`, [companyId, bookingId])).rows[0];
    return r ? { bookingId, state: r.estado_reserva, staffId: r.id_personal, receptionConfirmedAt: r.fecha_confirmacion_recepcion, slotId: r.id_cupo, createdAt: r.fecha_creacion } : null;
  }

  async assignStaff(bookingId: string, staffId: string, managerId: string | null, tx: Transaction): Promise<boolean> {
    // RN-04: el trigger de la base valida además que el personal esté verificado y sea de la empresa.
    const r = await this.query(tx,
      `update public.reserva set id_personal = $2, id_responsable = $3, fecha_asignacion = now()
        where id_reserva = $1 and estado_reserva = 'confirmada' and id_personal is null`, [bookingId, staffId, managerId]);
    return (r.rowCount ?? 0) > 0;
  }

  async reassignStaff(bookingId: string, staffId: string, managerId: string | null, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva
          set id_personal = $2, id_responsable = $3, fecha_asignacion = now(), fecha_confirmacion_recepcion = null
        where id_reserva = $1 and estado_reserva = 'confirmada' and id_personal is not null
          and id_personal is distinct from $2`, [bookingId, staffId, managerId]);
    return (r.rowCount ?? 0) > 0;
  }

  async cancelByCompany(bookingId: string, managerId: string, reason: string, tx: Transaction): Promise<{ slotId: string } | null> {
    const r = await this.query<{ id_cupo: string }>(tx,
      `update public.reserva set estado_reserva = 'cancelada', motivo_cancelacion = $3, id_responsable = $2
        where id_reserva = $1 and estado_reserva = 'confirmada' returning id_cupo`, [bookingId, managerId, reason]);
    return r.rows[0] ? { slotId: r.rows[0].id_cupo } : null;
  }

  constructor(pool: Pool) {
    super(pool);
  }

  // ---------------------------------------------------------------- administrador (BACKEND-3 G6)

  async lockForAdmin(bookingId: string, tx: Transaction): Promise<AdminBookingLock | null> {
    const r = (await this.query<{
      codigo_reserva: string; id_usuario: string; id_empresa: string; estado_reserva: BookingState; id_personal: string | null; id_cupo: string;
      fecha_hora: Date; hora_inicio_real: Date | null; requiere_revision: boolean; notas: string | null;
    }>(tx,
      `select codigo_reserva, id_usuario, id_empresa, estado_reserva, id_personal, id_cupo, fecha_hora, hora_inicio_real, requiere_revision, notas
         from public.reserva where id_reserva = $1 for update`, [bookingId])).rows[0];
    return r ? {
      bookingId, code: r.codigo_reserva, householdId: r.id_usuario, companyId: r.id_empresa, state: r.estado_reserva, staffId: r.id_personal,
      slotId: r.id_cupo, startsAt: r.fecha_hora, startedAt: r.hora_inicio_real, requiresReview: r.requiere_revision, notes: r.notas,
    } : null;
  }

  async reschedule(bookingId: string, slotId: string, startsAt: Date, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set id_cupo = $2, fecha_hora = $3
        where id_reserva = $1 and estado_reserva in ('agendada', 'confirmada')`, [bookingId, slotId, startsAt]);
    return (r.rowCount ?? 0) > 0;
  }

  async unassignStaff(bookingId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set id_personal = null, id_responsable = null, fecha_asignacion = null, fecha_confirmacion_recepcion = null
        where id_reserva = $1 and estado_reserva = 'confirmada' and id_personal is not null`, [bookingId]);
    return (r.rowCount ?? 0) > 0;
  }

  async completeReviewed(bookingId: string, endedAt: Date, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva
          set estado_reserva = 'completada', hora_fin_real = $2, requiere_revision = false, motivo_revision = null, fecha_revision = null
        where id_reserva = $1 and requiere_revision and estado_reserva in ('confirmada', 'en_camino', 'en_ejecucion')`, [bookingId, endedAt]);
    return (r.rowCount ?? 0) > 0;
  }

  async clearReview(bookingId: string, tx: Transaction): Promise<void> {
    await this.query(tx,
      'update public.reserva set requiere_revision = false, motivo_revision = null, fecha_revision = null where id_reserva = $1 and requiere_revision', [bookingId]);
  }

  async setNotes(bookingId: string, notes: string | null, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.reserva set notas = $2 where id_reserva = $1 and estado_reserva not in ('completada', 'cancelada')`, [bookingId, notes]);
    return (r.rowCount ?? 0) > 0;
  }

  async payable(bookingId: string, tx?: Transaction): Promise<PayableBooking | null> {
    const row = (await this.query<{ id_usuario: string; codigo_reserva: string; estado_reserva: BookingState; precio_total: string; subtotal: string; fecha_creacion: Date; id_cupo: string }>(tx,
      // Dentro de una transacción bloquea la fila: dos pagos o notificaciones de la misma reserva van de a uno.
      `select id_usuario, codigo_reserva, estado_reserva, precio_total, subtotal, fecha_creacion, id_cupo from public.reserva where id_reserva = $1${tx ? ' for update' : ''}`, [bookingId])).rows[0];
    return row ? {
      bookingId, householdId: row.id_usuario, code: row.codigo_reserva, state: row.estado_reserva,
      subtotalCents: numericToCents(row.subtotal), totalCents: numericToCents(row.precio_total), createdAt: row.fecha_creacion, slotId: row.id_cupo,
    } : null;
  }

  async confirmPaid(bookingId: string, tx: Transaction): Promise<boolean> {
    // RN-05: el trigger exige un pago aprobado; aquí además solo se confirma desde agendada.
    const r = await this.query(tx,
      "update public.reserva set estado_reserva = 'confirmada' where id_reserva = $1 and estado_reserva = 'agendada'", [bookingId]);
    return (r.rowCount ?? 0) > 0;
  }

  async cancelUnpaid(bookingId: string, reason: string, tx: Transaction): Promise<{ slotId: string } | null> {
    const r = await this.query<{ id_cupo: string }>(tx,
      `update public.reserva set estado_reserva = 'cancelada', motivo_cancelacion = $2
        where id_reserva = $1 and estado_reserva = 'agendada' returning id_cupo`, [bookingId, reason]);
    return r.rows[0] ? { slotId: r.rows[0].id_cupo } : null;
  }

  async cancelFrom(bookingId: string, from: readonly BookingState[], reason: string, tx: Transaction): Promise<{ slotId: string } | null> {
    // UPDATE condicionado al estado de origen: dos cancelaciones simultáneas liberan el cupo una sola vez.
    const r = await this.query<{ id_cupo: string }>(tx,
      `update public.reserva set estado_reserva = 'cancelada', motivo_cancelacion = $3
        where id_reserva = $1 and estado_reserva = any($2::public.estado_reserva[]) returning id_cupo`, [bookingId, [...from], reason]);
    return r.rows[0] ? { slotId: r.rows[0].id_cupo } : null;
  }

  async expiredHolds(createdBefore: Date, limit: number, onlyBookingIds?: readonly string[]): Promise<{ bookingId: string }[]> {
    const r = await this.query<{ id_reserva: string }>(undefined,
      `select id_reserva from public.reserva
        where estado_reserva = 'agendada' and fecha_creacion < $1 and ($3::uuid[] is null or id_reserva = any($3::uuid[]))
        order by fecha_creacion, id_reserva limit $2`, [createdBefore, limit, onlyBookingIds ? [...onlyBookingIds] : null]);
    return r.rows.map((x) => ({ bookingId: x.id_reserva }));
  }

  async insert(b: NewBooking, tx: Transaction): Promise<void> {
    await this.query(tx,
      `insert into public.reserva (id_reserva, codigo_reserva, id_usuario, id_empresa, id_categoria, id_cupo,
         direccion_alias, direccion_calle, direccion_sector, direccion_ciudad, direccion_latitud, direccion_longitud, cantidad_habitaciones, notas, fecha_hora,
         precio_categoria, subtotal_adicionales, subtotal, itbis, precio_total, estado_reserva, categoria_nombre, creado_por_administrador)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 'agendada', $21, $22)`,
      [b.bookingId, b.code, b.householdId, b.companyId, b.categoryId, b.slotId,
        b.address.alias, b.address.street, b.address.sector, b.address.city, b.address.latitude, b.address.longitude, b.rooms, b.notes, b.startsAt,
        centsToNumeric(b.categoryPriceCents), centsToNumeric(b.addonsSubtotalCents), centsToNumeric(b.subtotalCents),
        centsToNumeric(b.itbisCents), centsToNumeric(b.totalCents), b.categoryName, b.createdByAdmin ?? null],
      { perConstraint: { reserva_codigo_reserva_key: () => new Conflict('Código de reserva repetido', 'duplicate_code') } });
    for (const a of b.addons) {
      await this.query(tx,
        'insert into public.reserva_servicio_adicional (id_reserva, id_servicio_adicional, precio_congelado, nombre_congelado) values ($1, $2, $3, $4)',
        [b.bookingId, a.addonId, centsToNumeric(a.priceCents), a.name]);
    }
  }

  async listForHousehold(householdId: string, f: { state?: BookingState; limit: number; offset: number }): Promise<{ items: BookingSummary[]; total: number }> {
    const r = await this.query<Row & { total: string }>(undefined,
      `select ${SUMMARY}, count(*) over () as total ${FROM}
        where r.id_usuario = $1 and ($2::public.estado_reserva is null or r.estado_reserva = $2::public.estado_reserva)
        order by r.fecha_hora desc, r.id_reserva desc
        limit $3 offset $4`, [householdId, f.state ?? null, f.limit, f.offset]);
    let total = r.rows[0] ? Number(r.rows[0].total) : 0;
    if (!r.rows[0] && f.offset > 0) {
      const count = await this.query<{ n: string }>(undefined,
        `select count(*) as n from public.reserva r where r.id_usuario = $1
           and ($2::public.estado_reserva is null or r.estado_reserva = $2::public.estado_reserva)`, [householdId, f.state ?? null]);
      total = Number(count.rows[0]?.n ?? 0);
    }
    return { items: r.rows.map(toSummary), total };
  }

  /** Detalle con sus adicionales en UNA consulta (CP8.2: una ida y vuelta menos hasta la base). */
  async getForHousehold(householdId: string, bookingId: string, tx?: Transaction): Promise<BookingDetail | null> {
    const row = (await this.query<DetailRow & { adicionales: { id_servicio_adicional: string; nombre: string; precio_congelado: string }[] }>(tx,
      `select ${SUMMARY}, r.id_cupo, r.direccion_alias, r.direccion_calle, r.direccion_sector, r.direccion_ciudad, r.direccion_latitud, r.direccion_longitud,
              r.cantidad_habitaciones, r.notas, r.precio_categoria, r.subtotal_adicionales, r.subtotal, r.itbis, r.motivo_cancelacion,
              coalesce((select json_agg(json_build_object('id_servicio_adicional', rsa.id_servicio_adicional, 'nombre', rsa.nombre_congelado,
                                                          'precio_congelado', rsa.precio_congelado::text) order by rsa.nombre_congelado, rsa.id_servicio_adicional)
                          from public.reserva_servicio_adicional rsa
                         where rsa.id_reserva = r.id_reserva), '[]'::json) as adicionales
         ${FROM}
        where r.id_usuario = $1 and r.id_reserva = $2`, [householdId, bookingId])).rows[0];
    if (!row) return null;
    const addons = { rows: row.adicionales };
    return {
      ...toSummary(row),
      slotId: row.id_cupo,
      address: { alias: row.direccion_alias, street: row.direccion_calle, sector: row.direccion_sector, city: row.direccion_ciudad, latitude: toCoordinate(row.direccion_latitud), longitude: toCoordinate(row.direccion_longitud) },
      rooms: row.cantidad_habitaciones, notes: row.notas,
      categoryPriceCents: numericToCents(row.precio_categoria),
      addons: addons.rows.map((a) => ({ addonId: a.id_servicio_adicional, name: a.nombre, priceCents: numericToCents(a.precio_congelado) })),
      addonsSubtotalCents: numericToCents(row.subtotal_adicionales), subtotalCents: numericToCents(row.subtotal),
      itbisCents: numericToCents(row.itbis), cancellationReason: row.motivo_cancelacion,
    };
  }
}
