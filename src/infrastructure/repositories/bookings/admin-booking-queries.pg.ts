import type { Pool } from 'pg';
import type {
  AdminBookingDetail, AdminBookingFilter, AdminBookingQueries, AdminBookingSummary,
} from '../../../domain/bookings/repositories/admin-booking-queries.js';
import type { BookingState } from '../../../domain/bookings/repositories/bookings.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { numericToCents } from '../../db/money-pg.js';
import { toCoordinate } from '../../db/coordinates-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Consulta de reservas para el administrador (módulo bookings, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

const SUMMARY_SELECT = `
  select r.id_reserva, r.codigo_reserva, r.estado_reserva, r.fecha_hora, r.fecha_creacion, e.id_empresa, e.nombre_comercial,
         r.categoria_nombre as categoria, r.direccion_sector, r.precio_total, r.requiere_revision, r.motivo_revision
    from public.reserva r
    join public.empresa e on e.id_empresa = r.id_empresa
    join public.categoria_servicio c on c.id_categoria = r.id_categoria`;

interface SummaryRow {
  id_reserva: string; codigo_reserva: string; estado_reserva: BookingState; fecha_hora: Date; fecha_creacion: Date; id_empresa: string;
  nombre_comercial: string; categoria: string; direccion_sector: string; precio_total: string; requiere_revision: boolean; motivo_revision: string | null;
}

const toSummary = (r: SummaryRow): AdminBookingSummary => ({
  bookingId: r.id_reserva, code: r.codigo_reserva, state: r.estado_reserva, startsAt: r.fecha_hora, createdAt: r.fecha_creacion,
  companyId: r.id_empresa, companyName: r.nombre_comercial, categoryName: r.categoria, sector: r.direccion_sector, totalCents: numericToCents(r.precio_total),
  requiresReview: r.requiere_revision, reviewReason: r.motivo_revision,
});

export class AdminBookingQueriesPg extends PgRepository implements AdminBookingQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(filter: AdminBookingFilter, page: { limit: number; offset: number }): Promise<{ items: AdminBookingSummary[]; total: number }> {
    const where = `where ($1::public.estado_reserva is null or r.estado_reserva = $1::public.estado_reserva)
       and ($2::uuid is null or r.id_empresa = $2::uuid)
       and ($3::timestamptz is null or r.fecha_hora >= $3::timestamptz)
       and ($4::timestamptz is null or r.fecha_hora < $4::timestamptz)
       and ($5::text is null or upper(r.codigo_reserva) = upper($5::text))
       and ($6::uuid is null or r.id_categoria = $6::uuid)
       and ($7::uuid is null or r.id_personal = $7::uuid)
       and ($8::uuid is null or r.id_usuario = $8::uuid)
       and ($9::boolean is null or r.requiere_revision = $9::boolean)`;
    const params = [filter.state ?? null, filter.companyId ?? null, filter.from ?? null, filter.to ?? null, filter.code ?? null,
      filter.categoryId ?? null, filter.staffId ?? null, filter.householdId ?? null, filter.requiresReview ?? null];
    const order = orderClause({ startsAt: 'r.fecha_hora', createdAt: 'r.fecha_creacion', total: 'r.precio_total' }, filter.sort, filter.direction,
      'r.fecha_hora desc, r.id_reserva', 'r.id_reserva');
    const [rows, count] = await Promise.all([
      this.query<SummaryRow>(undefined, `${SUMMARY_SELECT} ${where} order by ${order} limit $10 offset $11`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.reserva r ${where}`, params),
    ]);
    return { items: rows.rows.map(toSummary), total: count.rows[0]?.n ?? 0 };
  }

  async get(bookingId: string): Promise<AdminBookingDetail | null> {
    const row = (await this.query<SummaryRow & {
      id_usuario: string; direccion_alias: string | null; direccion_calle: string; direccion_ciudad: string; direccion_latitud: string | null; direccion_longitud: string | null; cantidad_habitaciones: number | null;
      notas: string | null; motivo_cancelacion: string | null; precio_categoria: string; subtotal: string; itbis: string;
      id_personal: string | null; nombres: string | null; apellidos: string | null; fecha_asignacion: Date | null; fecha_confirmacion_recepcion: Date | null;
      hora_llegada_real: Date | null; hora_inicio_real: Date | null; hora_fin_real: Date | null;
    }>(undefined,
      `select r.id_reserva, r.codigo_reserva, r.estado_reserva, r.fecha_hora, r.fecha_creacion, e.id_empresa, e.nombre_comercial,
              r.categoria_nombre as categoria, r.direccion_sector, r.precio_total, r.requiere_revision, r.motivo_revision, r.id_usuario, r.direccion_alias, r.direccion_calle, r.direccion_ciudad, r.direccion_latitud, r.direccion_longitud,
              r.cantidad_habitaciones, r.notas, r.motivo_cancelacion, r.precio_categoria, r.subtotal, r.itbis,
              r.id_personal, p.nombres, p.apellidos, r.fecha_asignacion, r.fecha_confirmacion_recepcion,
              r.hora_llegada_real, r.hora_inicio_real, r.hora_fin_real
         from public.reserva r
         join public.empresa e on e.id_empresa = r.id_empresa
         join public.categoria_servicio c on c.id_categoria = r.id_categoria
         left join public.personal p on p.id_personal = r.id_personal
        where r.id_reserva = $1`, [bookingId])).rows[0];
    if (!row) return null;

    const [addons, payment, attempts, milestones, incidents, tickets] = await Promise.all([
      this.query<{ nombre: string; precio_congelado: string }>(undefined,
        `select rsa.nombre_congelado as nombre, rsa.precio_congelado from public.reserva_servicio_adicional rsa
          where rsa.id_reserva = $1 order by rsa.nombre_congelado`, [bookingId]),
      this.query<{
        estado: 'pendiente' | 'aprobado' | 'rechazado' | 'reembolsado'; metodo_pago: 'tarjeta_credito' | 'tarjeta_debito' | 'transferencia';
        monto_cobrado: string; comision_poppins: string; monto_neto: string; monto_reembolsado: string; estado_liquidacion: 'por_liquidar' | 'liquidada';
        referencia_transaccion: string | null; fecha_transaccion: Date | null;
      }>(undefined,
        `select estado, metodo_pago, monto_cobrado, comision_poppins, monto_neto, monto_reembolsado, estado_liquidacion, referencia_transaccion, fecha_transaccion
           from public.pago where id_reserva = $1`, [bookingId]),
      this.query<{ referencia_transaccion: string; resultado: string; motivo: string | null; fecha_creacion: Date }>(undefined,
        'select referencia_transaccion, resultado, motivo, fecha_creacion from interno.intento_pago where id_reserva = $1 order by fecha_creacion, id', [bookingId]),
      this.query<{ evento_seguimiento: string; eta_minutos: number | null; fecha_evento: Date }>(undefined,
        'select evento_seguimiento, eta_minutos, fecha_evento from public.seguimiento where id_reserva = $1 order by fecha_evento, id_seguimiento', [bookingId]),
      this.query<{ id_incidencia: string; tipo_incidencia: string; estado: string; fecha_creacion: Date }>(undefined,
        'select id_incidencia, tipo_incidencia, estado, fecha_creacion from public.incidencia where id_reserva = $1 order by fecha_creacion, id_incidencia', [bookingId]),
      this.query<{ id_ticket: string; codigo_ticket: string; tipo: string; prioridad: string; estado_ticket: string; fecha_creacion: Date }>(undefined,
        'select id_ticket, codigo_ticket, tipo, prioridad, estado_ticket, fecha_creacion from public.ticket_soporte where id_reserva = $1 order by fecha_creacion, id_ticket', [bookingId]),
    ]);
    const pay = payment.rows[0];
    return {
      ...toSummary(row),
      householdId: row.id_usuario,
      address: { alias: row.direccion_alias, street: row.direccion_calle, sector: row.direccion_sector, city: row.direccion_ciudad, latitude: toCoordinate(row.direccion_latitud), longitude: toCoordinate(row.direccion_longitud) },
      rooms: row.cantidad_habitaciones, notes: row.notas, cancellationReason: row.motivo_cancelacion,
      breakdown: {
        categoryPriceCents: numericToCents(row.precio_categoria),
        addons: addons.rows.map((a) => ({ name: a.nombre, priceCents: numericToCents(a.precio_congelado) })),
        subtotalCents: numericToCents(row.subtotal), itbisCents: numericToCents(row.itbis), totalCents: numericToCents(row.precio_total),
      },
      payment: pay ? {
        state: pay.estado, methodType: pay.metodo_pago, chargedCents: numericToCents(pay.monto_cobrado),
        commissionCents: numericToCents(pay.comision_poppins), netCents: numericToCents(pay.monto_neto), refundedCents: numericToCents(pay.monto_reembolsado),
        settlementState: pay.estado_liquidacion, reference: pay.referencia_transaccion, transactionDate: pay.fecha_transaccion,
        attempts: attempts.rows.map((a) => ({ reference: a.referencia_transaccion, result: a.resultado, reason: a.motivo, at: a.fecha_creacion })),
      } : null,
      staff: row.id_personal ? {
        staffId: row.id_personal, firstNames: row.nombres ?? '', lastNames: row.apellidos ?? '',
        assignedAt: row.fecha_asignacion, receptionConfirmedAt: row.fecha_confirmacion_recepcion,
      } : null,
      arrivedAt: row.hora_llegada_real, startedAt: row.hora_inicio_real, endedAt: row.hora_fin_real,
      milestones: milestones.rows.map((m) => ({ event: m.evento_seguimiento, etaMinutes: m.eta_minutos, at: m.fecha_evento })),
      incidents: incidents.rows.map((i) => ({ incidentId: i.id_incidencia, type: i.tipo_incidencia, state: i.estado, createdAt: i.fecha_creacion })),
      tickets: tickets.rows.map((t) => ({ ticketId: t.id_ticket, code: t.codigo_ticket, type: t.tipo, priority: t.prioridad, state: t.estado_ticket, createdAt: t.fecha_creacion })),
    };
  }
}
